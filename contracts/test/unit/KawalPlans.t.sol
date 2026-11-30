// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {KawalPlans} from "../../src/KawalPlans.sol";
import {MockToken} from "../utils/DexMocks.sol";
import {FalseReturnToken, NoReturnToken, RebaseDownToken, ReentrantToken, TaxToken} from "../utils/EvilTokens.sol";

/// @dev KawalPlans with a 6-decimal QUSDC stand-in and the prices of config/pricing.json: free 0, builder 25 and
///      wallet 250 QUSDC per 30-day period.
contract KawalPlansTest is Test {
    event Subscribed(
        address indexed account,
        address indexed payer,
        uint256 indexed planId,
        uint256 periods,
        uint256 amount,
        uint256 paidUntil
    );

    KawalPlans internal plans;
    MockToken internal qusdc;

    address internal constant TREASURY = address(0x7EA5);
    address internal constant PAYER = address(0xA11CE);
    address internal constant FRIEND = address(0xB0B);
    uint64 internal constant PERIOD = 30 days;
    uint256 internal constant T0 = 1_800_000_000;
    uint256 internal constant FREE = 0;
    uint256 internal constant BUILDER = 1;
    uint256 internal constant WALLET = 2;
    uint256 internal constant BUILDER_PRICE = 25_000_000;
    uint256 internal constant WALLET_PRICE = 250_000_000;
    uint256 internal constant FUNDS = 10_000e6;
    uint256 internal constant ANY = type(uint256).max;

    function setUp() public {
        vm.warp(T0);
        qusdc = new MockToken("QUSDC", 6);
        plans = _plansFor(address(qusdc));
    }

    // ----- wiring -----

    function test_constructorKeepsTheWiring() public view {
        assertEq(address(plans.TOKEN()), address(qusdc));
        assertEq(plans.TREASURY(), TREASURY);
        assertEq(plans.PERIOD(), PERIOD);
        assertEq(plans.MAX_PERIODS(), 12);
        assertEq(plans.planCount(), 3);
        assertEq(plans.price(FREE), 0);
        assertEq(plans.price(BUILDER), BUILDER_PRICE);
        assertEq(plans.price(WALLET), WALLET_PRICE);
    }

    // One reverted deployment per test: forge coverage records only the first one within a test.
    function test_constructorRejectsAZeroToken() public {
        vm.expectRevert(KawalPlans.ZeroAddress.selector);
        new KawalPlans(IERC20(address(0)), TREASURY, PERIOD, _prices());
    }

    function test_constructorRejectsAZeroTreasury() public {
        vm.expectRevert(KawalPlans.ZeroAddress.selector);
        new KawalPlans(IERC20(address(qusdc)), address(0), PERIOD, _prices());
    }

    function test_constructorRejectsAZeroPeriod() public {
        vm.expectRevert(KawalPlans.ZeroPeriod.selector);
        new KawalPlans(IERC20(address(qusdc)), TREASURY, 0, _prices());
    }

    function test_holdsNoNativeQie() public {
        (bool ok,) = address(plans).call{value: 1}("");
        assertFalse(ok);
    }

    // ----- paying -----

    function test_subscribePaysTheTreasuryAndEmits() public {
        uint256 until = T0 + 3 * uint256(PERIOD);
        vm.expectEmit(true, true, true, true, address(plans));
        emit Subscribed(PAYER, PAYER, BUILDER, 3, 3 * BUILDER_PRICE, until);
        vm.prank(PAYER);
        assertEq(plans.subscribe(BUILDER, 3, PAYER, 3 * BUILDER_PRICE), until);

        assertEq(qusdc.balanceOf(TREASURY), 3 * BUILDER_PRICE);
        assertEq(qusdc.balanceOf(PAYER), FUNDS - 3 * BUILDER_PRICE);
        assertEq(qusdc.balanceOf(address(plans)), 0);
        assertEq(plans.paidUntil(PAYER, BUILDER), until);
        assertTrue(plans.active(PAYER, BUILDER));
        assertFalse(plans.active(PAYER, WALLET));
        assertEq(plans.paidUntil(PAYER, WALLET), 0);
    }

    function test_extendsAnActivePlanFromItsCurrentEnd() public {
        vm.startPrank(PAYER);
        uint256 first = plans.subscribe(BUILDER, 1, PAYER, BUILDER_PRICE);
        vm.warp(T0 + 10 days);
        uint256 second = plans.subscribe(BUILDER, 2, PAYER, 2 * BUILDER_PRICE);
        vm.stopPrank();
        assertEq(first, T0 + PERIOD);
        // From the end of the first period, not from now: the 20 paid days left are kept.
        assertEq(second, T0 + 3 * uint256(PERIOD));
        assertEq(qusdc.balanceOf(TREASURY), 3 * BUILDER_PRICE);
    }

    function test_renewsAnExpiredPlanFromNow() public {
        vm.prank(PAYER);
        plans.subscribe(WALLET, 1, PAYER, WALLET_PRICE);
        vm.warp(T0 + PERIOD + 5 days);
        assertFalse(plans.active(PAYER, WALLET));
        vm.prank(PAYER);
        assertEq(plans.subscribe(WALLET, 1, PAYER, WALLET_PRICE), T0 + 2 * uint256(PERIOD) + 5 days);
        assertTrue(plans.active(PAYER, WALLET));
    }

    /// The paid-until second itself is no longer covered, and a renewal at that second starts there:
    /// no gap and no overlap.
    function test_planEndsAtItsPaidUntilSecond() public {
        vm.prank(PAYER);
        uint256 until = plans.subscribe(BUILDER, 1, PAYER, BUILDER_PRICE);
        vm.warp(until - 1);
        assertTrue(plans.active(PAYER, BUILDER));
        vm.warp(until);
        assertFalse(plans.active(PAYER, BUILDER));
        vm.prank(PAYER);
        assertEq(plans.subscribe(BUILDER, 1, PAYER, BUILDER_PRICE), until + PERIOD);
    }

    function test_aGiftPaysForAnotherAccount() public {
        vm.expectEmit(true, true, true, true, address(plans));
        emit Subscribed(FRIEND, PAYER, WALLET, 1, WALLET_PRICE, T0 + PERIOD);
        vm.prank(PAYER);
        plans.subscribe(WALLET, 1, FRIEND, WALLET_PRICE);

        assertTrue(plans.active(FRIEND, WALLET));
        assertFalse(plans.active(PAYER, WALLET));
        assertEq(qusdc.balanceOf(PAYER), FUNDS - WALLET_PRICE);
        assertEq(qusdc.balanceOf(FRIEND), 0);
        assertEq(qusdc.balanceOf(TREASURY), WALLET_PRICE);
    }

    function test_twelvePeriodsIsTheMostInOneCall() public {
        vm.prank(PAYER);
        assertEq(plans.subscribe(BUILDER, 12, PAYER, ANY), T0 + 12 * uint256(PERIOD));
        assertEq(qusdc.balanceOf(TREASURY), 12 * BUILDER_PRICE);
    }

    // ----- refusals -----

    function test_revertsAboveTheCallersMax() public {
        vm.startPrank(PAYER);
        vm.expectRevert(abi.encodeWithSelector(KawalPlans.AboveMax.selector, 2 * WALLET_PRICE, 2 * WALLET_PRICE - 1));
        plans.subscribe(WALLET, 2, PAYER, 2 * WALLET_PRICE - 1);
        plans.subscribe(WALLET, 2, PAYER, 2 * WALLET_PRICE);
        vm.stopPrank();
        assertEq(qusdc.balanceOf(TREASURY), 2 * WALLET_PRICE);
    }

    function test_revertsOnAnUnknownPlan() public {
        vm.prank(PAYER);
        vm.expectRevert(abi.encodeWithSelector(KawalPlans.UnknownPlan.selector, 3));
        plans.subscribe(3, 1, PAYER, ANY);
        vm.expectRevert(abi.encodeWithSelector(KawalPlans.UnknownPlan.selector, 3));
        plans.price(3);
        assertFalse(plans.active(PAYER, 3));
    }

    function test_revertsOnTheFreePlan() public {
        vm.prank(PAYER);
        vm.expectRevert(abi.encodeWithSelector(KawalPlans.FreePlan.selector, FREE));
        plans.subscribe(FREE, 1, PAYER, ANY);
    }

    function test_revertsOnZeroOrTooManyPeriods() public {
        vm.startPrank(PAYER);
        vm.expectRevert(abi.encodeWithSelector(KawalPlans.BadPeriods.selector, 0));
        plans.subscribe(BUILDER, 0, PAYER, ANY);
        vm.expectRevert(abi.encodeWithSelector(KawalPlans.BadPeriods.selector, 13));
        plans.subscribe(BUILDER, 13, PAYER, ANY);
        vm.stopPrank();
    }

    function test_revertsOnTheZeroAccount() public {
        vm.prank(PAYER);
        vm.expectRevert(KawalPlans.ZeroAccount.selector);
        plans.subscribe(BUILDER, 1, address(0), ANY);
    }

    function test_revertsWithoutApprovalOrFunds() public {
        vm.prank(FRIEND);
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(plans), 0, BUILDER_PRICE)
        );
        plans.subscribe(BUILDER, 1, FRIEND, BUILDER_PRICE);

        vm.prank(FRIEND);
        qusdc.approve(address(plans), BUILDER_PRICE);
        vm.prank(FRIEND);
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, FRIEND, 0, BUILDER_PRICE)
        );
        plans.subscribe(BUILDER, 1, FRIEND, BUILDER_PRICE);
        assertEq(plans.paidUntil(FRIEND, BUILDER), 0);
    }

    /// The treasury paying itself moves nothing, so it cannot record a plan without new money arriving.
    function test_theTreasuryCannotPayItself() public {
        qusdc.mint(TREASURY, FUNDS);
        vm.startPrank(TREASURY);
        qusdc.approve(address(plans), ANY);
        vm.expectRevert(abi.encodeWithSelector(KawalPlans.ShortTransfer.selector, 0, BUILDER_PRICE));
        plans.subscribe(BUILDER, 1, FRIEND, BUILDER_PRICE);
        vm.stopPrank();
    }

    // ----- hostile tokens -----

    /// A fee-on-transfer token delivers less than the price, so no plan is recorded and nothing moves.
    function test_refusesAFeeOnTransferToken() public {
        TaxToken tax = new TaxToken(100); // burns 1% of every transfer
        KawalPlans p = _plansFor(address(tax));
        vm.prank(PAYER);
        vm.expectRevert(abi.encodeWithSelector(KawalPlans.ShortTransfer.selector, 24_750_000, BUILDER_PRICE));
        p.subscribe(BUILDER, 1, PAYER, BUILDER_PRICE);
        assertEq(p.paidUntil(PAYER, BUILDER), 0);
        assertEq(tax.balanceOf(TREASURY), 0);
        assertEq(tax.balanceOf(PAYER), FUNDS);
    }

    /// A rebasing token that halves other balances during the payment leaves the treasury with less than before.
    function test_refusesATokenThatShrinksTheTreasury() public {
        RebaseDownToken rebase = new RebaseDownToken();
        rebase.arm(PAYER, 5_000);
        rebase.mint(TREASURY, 100e6);
        KawalPlans p = _plansFor(address(rebase));
        vm.prank(PAYER);
        vm.expectRevert(abi.encodeWithSelector(KawalPlans.ShortTransfer.selector, 0, BUILDER_PRICE));
        p.subscribe(BUILDER, 1, PAYER, BUILDER_PRICE);
    }

    /// A token that calls `subscribe` again from inside the payment: the inner payment reaches the treasury during
    /// the outer one, the outer sees more than it asked for, and both revert.
    function test_refusesAPaymentThatReentersThroughTheToken() public {
        ReentrantToken re = new ReentrantToken();
        KawalPlans p = _plansFor(address(re));
        re.mint(address(re), FUNDS);
        vm.prank(address(re));
        re.approve(address(p), ANY);
        re.arm(PAYER, address(p), abi.encodeCall(KawalPlans.subscribe, (BUILDER, 1, FRIEND, BUILDER_PRICE)));

        vm.prank(PAYER);
        vm.expectRevert(abi.encodeWithSelector(KawalPlans.ShortTransfer.selector, 2 * BUILDER_PRICE, BUILDER_PRICE));
        p.subscribe(BUILDER, 1, PAYER, BUILDER_PRICE);
        assertEq(p.paidUntil(PAYER, BUILDER), 0);
        assertEq(p.paidUntil(FRIEND, BUILDER), 0);
        assertEq(re.balanceOf(TREASURY), 0);
    }

    function test_refusesATokenThatReturnsFalse() public {
        FalseReturnToken f = new FalseReturnToken();
        KawalPlans p = _plansFor(address(f));
        f.setFailing(true);
        vm.prank(PAYER);
        vm.expectRevert(abi.encodeWithSelector(SafeERC20.SafeERC20FailedOperation.selector, address(f)));
        p.subscribe(BUILDER, 1, PAYER, BUILDER_PRICE);
    }

    function test_acceptsATokenThatReturnsNothing() public {
        NoReturnToken n = new NoReturnToken();
        KawalPlans p = _plansFor(address(n));
        vm.prank(PAYER);
        p.subscribe(BUILDER, 1, PAYER, BUILDER_PRICE);
        assertEq(n.balanceOf(TREASURY), BUILDER_PRICE);
        assertEq(n.balanceOf(address(p)), 0);
    }

    // ----- fuzz -----

    /// Any price, period length, number of periods and account: the treasury gains exactly price × periods, the
    /// contract and the allowance keep nothing, and a new plan runs periods × period from now.
    function testFuzz_subscribeChargesPriceTimesPeriods(
        uint256 unitPrice,
        uint64 periodSeconds,
        uint256 periods,
        address account
    ) public {
        unitPrice = bound(unitPrice, 1, type(uint128).max);
        periodSeconds = uint64(bound(periodSeconds, 1, 3_650 days));
        periods = bound(periods, 1, 12);
        vm.assume(account != address(0));
        uint256[] memory p = new uint256[](2);
        p[1] = unitPrice;
        KawalPlans fp = new KawalPlans(IERC20(address(qusdc)), TREASURY, periodSeconds, p);
        uint256 amount = unitPrice * periods;
        qusdc.mint(PAYER, amount);

        vm.startPrank(PAYER);
        qusdc.approve(address(fp), amount);
        uint256 until = fp.subscribe(1, periods, account, amount);
        vm.stopPrank();

        assertEq(qusdc.balanceOf(TREASURY), amount);
        assertEq(qusdc.balanceOf(address(fp)), 0);
        assertEq(qusdc.allowance(PAYER, address(fp)), 0);
        assertEq(until, T0 + periods * periodSeconds);
        assertEq(fp.paidUntil(account, 1), until);
        assertTrue(fp.active(account, 1));
    }

    /// Random price lists (some plans free), plan ids (some unknown), period counts (some out of range) and caps:
    /// the call fails with exactly the rule it breaks, and when it goes through the treasury gains price × periods.
    function testFuzz_followsTheRules(uint256 seed, uint256 count, uint256 planId, uint256 periods, uint256 maxAmount)
        public
    {
        uint256[] memory p = new uint256[](bound(count, 0, 6));
        for (uint256 i; i < p.length; ++i) {
            uint256 r = uint256(keccak256(abi.encode(seed, i)));
            p[i] = r % 4 == 0 ? 0 : 1 + (r >> 8) % 1e12;
        }
        KawalPlans fp = new KawalPlans(IERC20(address(qusdc)), TREASURY, PERIOD, p);
        planId = bound(planId, 0, p.length + 1);
        periods = bound(periods, 0, 13);
        uint256 amount = planId < p.length ? p[planId] * periods : 0;
        maxAmount = bound(maxAmount, amount / 2, 2 * amount + 1);
        qusdc.mint(PAYER, amount);

        bytes memory want;
        if (periods == 0 || periods > 12) want = abi.encodeWithSelector(KawalPlans.BadPeriods.selector, periods);
        else if (planId >= p.length) want = abi.encodeWithSelector(KawalPlans.UnknownPlan.selector, planId);
        else if (p[planId] == 0) want = abi.encodeWithSelector(KawalPlans.FreePlan.selector, planId);
        else if (amount > maxAmount) want = abi.encodeWithSelector(KawalPlans.AboveMax.selector, amount, maxAmount);

        vm.startPrank(PAYER);
        qusdc.approve(address(fp), ANY);
        if (want.length > 0) vm.expectRevert(want);
        fp.subscribe(planId, periods, PAYER, maxAmount);
        vm.stopPrank();

        bool paid = want.length == 0;
        assertEq(qusdc.balanceOf(TREASURY), paid ? amount : 0);
        assertEq(qusdc.balanceOf(address(fp)), 0);
        assertEq(fp.paidUntil(PAYER, planId), paid ? T0 + periods * uint256(PERIOD) : 0);
    }

    /// Two payments some time apart: the second extends from the first's end while it runs and from its own time
    /// once it has ended, so no paid second is lost or counted twice.
    function testFuzz_secondPaymentExtendsWithoutGapOrOverlap(uint256 first, uint256 second, uint256 gap) public {
        first = bound(first, 1, 12);
        second = bound(second, 1, 12);
        gap = bound(gap, 0, 24 * uint256(PERIOD));
        vm.startPrank(PAYER);
        uint256 end1 = plans.subscribe(BUILDER, first, PAYER, ANY);
        vm.warp(T0 + gap);
        uint256 end2 = plans.subscribe(BUILDER, second, PAYER, ANY);
        vm.stopPrank();

        uint256 start2 = T0 + gap < end1 ? end1 : T0 + gap;
        assertEq(end2, start2 + second * uint256(PERIOD));
        assertEq(qusdc.balanceOf(TREASURY), (first + second) * BUILDER_PRICE);
    }

    // ----- helpers -----

    function _prices() internal pure returns (uint256[] memory p) {
        p = new uint256[](3);
        (p[0], p[1], p[2]) = (0, BUILDER_PRICE, WALLET_PRICE);
    }

    /// @dev KawalPlans on `token` with the default prices; PAYER holds FUNDS of it and approved the contract for all.
    ///      Low-level calls, because some test tokens return nothing from `approve`.
    function _plansFor(address token) internal returns (KawalPlans p) {
        p = new KawalPlans(IERC20(token), TREASURY, PERIOD, _prices());
        (bool minted,) = token.call(abi.encodeWithSignature("mint(address,uint256)", PAYER, FUNDS));
        vm.prank(PAYER);
        (bool approved,) = token.call(abi.encodeWithSignature("approve(address,uint256)", address(p), ANY));
        assertTrue(minted && approved, "token setup");
    }
}
