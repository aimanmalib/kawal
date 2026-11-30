// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {KawalPlans} from "../../src/KawalPlans.sol";
import {MockToken} from "../utils/DexMocks.sol";

/// @dev Drives KawalPlans with random payments between four wallets (gifts included), after a random wait. Half the
///      calls are valid payments (a paid plan, 1 to 12 periods, a cap at or above the amount due, enough funds and
///      allowance) and must go through; the other half are random (free and unknown plans, period counts out of range,
///      caps below the amount, random allowances, empty wallets) and mostly revert. One action per call keeps both
///      outcomes in every run.
contract PlansHandler is Test {
    KawalPlans internal immutable plans;
    MockToken internal immutable qusdc;
    address[] internal wallets;

    /// @dev Sum of `amount` over every Subscribed log: what the API would count as paid.
    uint256 public loggedTotal;
    /// @dev Calls that broke a rule (a valid payment refused, or a wrong amount, paid-until or log); must stay 0.
    uint256 public broken;
    uint256 public succeeded;
    uint256 public reverted;

    constructor(KawalPlans plans_, MockToken qusdc_) {
        (plans, qusdc) = (plans_, qusdc_);
        for (uint256 i; i < 4; ++i) {
            address w = address(uint160(0xA000 + i));
            wallets.push(w);
            qusdc.mint(w, 2_000e6);
            vm.prank(w);
            qusdc.approve(address(plans), type(uint256).max);
        }
    }

    /// @dev Plan 0 is the only free plan in this setup, so plans 1 to planCount() - 1 are the paid ones.
    function pay(uint256 seed, uint256 planId, uint256 periods, uint256 maxAmount) external {
        uint256 r = uint256(keccak256(abi.encode(seed)));
        vm.warp(vm.getBlockTimestamp() + r % 60 days);
        address payer = wallets[(r >> 64) % wallets.length];
        address account = wallets[(r >> 72) % wallets.length];
        bool valid = (r >> 80) % 2 == 0;
        uint256 count = plans.planCount();
        uint256 maxPeriods = plans.MAX_PERIODS();
        planId = valid ? bound(planId, 1, count - 1) : bound(planId, 0, count);
        periods = valid ? bound(periods, 1, maxPeriods) : bound(periods, 0, maxPeriods + 1);
        uint256 due = planId < count ? plans.price(planId) * periods : 0;
        maxAmount = valid ? bound(maxAmount, due, 2 * due) : bound(maxAmount, due / 2, 2 * due + 1);
        if (valid) {
            uint256 held = qusdc.balanceOf(payer);
            if (held < due) qusdc.mint(payer, due - held);
            if (qusdc.allowance(payer, address(plans)) < due) {
                vm.prank(payer);
                qusdc.approve(address(plans), due);
            }
        } else if ((r >> 88) % 3 == 0) {
            vm.prank(payer);
            qusdc.approve(address(plans), (r >> 96) % 3_000e6);
        }
        uint256 previous = plans.paidUntil(account, planId);

        vm.recordLogs();
        vm.prank(payer);
        try plans.subscribe(planId, periods, account, maxAmount) returns (uint256 until) {
            ++succeeded;
            _check(account, payer, planId, periods, due, until, previous);
        } catch {
            ++reverted;
            if (valid) ++broken;
        }
    }

    function _check(
        address account,
        address payer,
        uint256 planId,
        uint256 periods,
        uint256 due,
        uint256 until,
        uint256 previous
    ) private {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        uint256 found;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != address(plans)) continue;
            ++found;
            (uint256 logPeriods, uint256 amount, uint256 logUntil) =
                abi.decode(logs[i].data, (uint256, uint256, uint256));
            loggedTotal += amount;
            bool ok = logs[i].topics[0] == KawalPlans.Subscribed.selector
                && logs[i].topics[1] == bytes32(uint256(uint160(account)))
                && logs[i].topics[2] == bytes32(uint256(uint160(payer))) && logs[i].topics[3] == bytes32(planId)
                && logPeriods == periods && amount == due && logUntil == until;
            if (!ok) ++broken;
        }
        // The time read through the cheatcode: a compiled `block.timestamp` may be reused across `vm.warp`.
        uint256 time = vm.getBlockTimestamp();
        uint256 start = time > previous ? time : previous;
        if (found != 1 || until != start + periods * plans.PERIOD() || plans.paidUntil(account, planId) != until) {
            ++broken;
        }
    }
}

/// @dev KawalPlans never holds a token, the treasury holds exactly the sum of the amounts its logs report, and every
///      payment follows the rules.
contract KawalPlansInvariantTest is Test {
    address internal constant TREASURY = address(0x7EA5);

    KawalPlans internal plans;
    MockToken internal qusdc;
    PlansHandler internal handler;

    function setUp() public {
        vm.warp(1_800_000_000);
        qusdc = new MockToken("QUSDC", 6);
        uint256[] memory prices = new uint256[](3);
        (prices[0], prices[1], prices[2]) = (0, 25_000_000, 250_000_000);
        plans = new KawalPlans(IERC20(address(qusdc)), TREASURY, 30 days, prices);
        handler = new PlansHandler(plans, qusdc);
        targetContract(address(handler));
    }

    function invariant_plansHoldNothing() public view {
        assertEq(qusdc.balanceOf(address(plans)), 0, "QUSDC left in KawalPlans");
        assertEq(address(plans).balance, 0, "QIE left in KawalPlans");
    }

    function invariant_treasuryHoldsExactlyWhatWasLogged() public view {
        assertEq(qusdc.balanceOf(TREASURY), handler.loggedTotal(), "treasury balance differs from the logged amounts");
    }

    function invariant_everyPaymentFollowsTheRules() public view {
        assertEq(handler.broken(), 0, "a payment broke a rule");
    }

    /// @dev Guards against a vacuous run: both outcomes must have been exercised in every run.
    function afterInvariant() public {
        emit log_named_uint("plans calls succeeded", handler.succeeded());
        emit log_named_uint("plans calls reverted", handler.reverted());
        assertGt(handler.succeeded(), 0, "no call succeeded");
        assertGt(handler.reverted(), 0, "no call reverted");
    }
}
