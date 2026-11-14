// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/console2.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {KawalRouter} from "../../src/KawalRouter.sol";
import {KawalFixtureToken} from "../../src/KawalFixtureToken.sol";
import {KawalForkBase} from "./KawalForkBase.sol";

/// @dev The scenarios of the mainnet evidence script (PRD 4.3 "Skrip"), run against real QIEDEX pools and feeds.
abstract contract KawalForkScenarios is KawalForkBase {
    /// @dev Oracle check on with a wide band: the fork proves the wiring, not today's spread.
    uint16 internal constant FORK_MAX_DEV_BPS = 1_000;
    uint32 internal constant FORK_MAX_ORACLE_AGE = 1 days;

    function test_fork_guardedBuyAndSellQusdc() public {
        address[] memory path = _path(wqie, qusdc);
        uint256 quote = _quote(10 ether, path);
        KawalRouter.Guard memory g =
            KawalRouter.Guard(quote * 99 / 100, 100, FORK_MAX_DEV_BPS, 100, FORK_MAX_ORACLE_AGE);
        vm.prank(USER);
        KawalRouter.Result memory r = kr.buy{value: 10 ether}(path, g, USER, block.timestamp + 60);
        assertGe(r.delivered, g.minOut);
        assertEq(r.buyTaxBps, 0);
        console2.log("buy 10 QIE -> QUSDC delivered", r.delivered, "oracle dev bps", r.oracleDevBps);
        _assertClean(qusdc);

        uint256 amount = r.delivered;
        address[] memory back = _path(qusdc, wqie);
        uint256 qieBefore = USER.balance;
        vm.startPrank(USER);
        IERC20(qusdc).approve(address(kr), amount);
        r = kr.sell(
            amount,
            back,
            KawalRouter.Guard(_quote(amount, back) * 99 / 100, 100, FORK_MAX_DEV_BPS, 0, FORK_MAX_ORACLE_AGE),
            USER,
            block.timestamp + 60
        );
        vm.stopPrank();
        assertEq(USER.balance - qieBefore, r.delivered);
        _assertClean(qusdc);
    }

    function test_fork_minOutRefusedOnChain() public {
        address[] memory path = _path(wqie, qusdc);
        uint256 quote = _quote(10 ether, path);
        vm.prank(USER);
        vm.expectPartialRevert(KawalRouter.MinOut.selector);
        kr.buy{value: 10 ether}(path, KawalRouter.Guard(quote + 1, 100, 10_000, 0, 0), USER, block.timestamp + 60);
    }

    function test_fork_fixtureTaxRefused() public {
        KawalFixtureToken tax = _fixture("Kawal Fixture Tax (test, do not buy)", "KTAX", 1500);
        vm.prank(DEMO);
        vm.expectRevert(abi.encodeWithSelector(KawalRouter.TaxTooHigh.selector, uint16(1500), uint16(500)));
        kr.buy{value: 0.1 ether}(
            _path(wqie, address(tax)), KawalRouter.Guard(0, 500, 10_000, 0, 0), DEMO, block.timestamp + 60
        );
        _assertClean(address(tax));
    }

    function test_fork_fixtureTrapProbeRefusedThenDirectSellFails() public {
        KawalFixtureToken trap = _fixture("Kawal Fixture Trap (test, do not buy)", "KTRAP", 0);
        address[] memory path = _path(wqie, address(trap));
        vm.prank(DEMO);
        vm.expectRevert(KawalRouter.SellProbeFailed.selector);
        kr.buy{value: 0.1 ether}(path, KawalRouter.Guard(0, 10_000, 10_000, 100, 0), DEMO, block.timestamp + 60);
        _assertClean(address(trap));

        // Without the trial sell the demo wallet can buy, and then cannot sell.
        vm.prank(DEMO);
        KawalRouter.Result memory r =
            kr.buy{value: 0.1 ether}(path, KawalRouter.Guard(0, 10_000, 10_000, 0, 0), DEMO, block.timestamp + 60);
        assertEq(trap.balanceOf(DEMO), r.delivered);
        _assertClean(address(trap));

        vm.startPrank(DEMO);
        trap.approve(address(qiedex), r.delivered);
        vm.expectRevert();
        qiedex.swapExactTokensForETHSupportingFeeOnTransferTokens(
            r.delivered, 0, _path(address(trap), wqie), DEMO, block.timestamp + 60
        );
        vm.stopPrank();
    }
}

/// @dev Pinned block: repeatable. FORK_BLOCK overrides the default (the block of evidence/spike.md).
contract KawalForkPinnedTest is KawalForkScenarios {
    uint256 internal constant DEFAULT_PINNED_BLOCK = 11_906_665;

    function forkBlock() internal view override returns (uint256) {
        return vm.envOr("FORK_BLOCK", DEFAULT_PINNED_BLOCK);
    }
}

/// @dev Smoke test on the latest block: catches changes on mainnet since the pin.
contract KawalForkLatestTest is KawalForkScenarios {
    function forkBlock() internal pure override returns (uint256) {
        return 0;
    }
}
