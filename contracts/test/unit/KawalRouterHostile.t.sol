// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {KawalRouter} from "../../src/KawalRouter.sol";
import {RouterFixture} from "../utils/RouterFixture.sol";
import {
    FalseReturnToken,
    NoReturnToken,
    RebaseDownToken,
    ReentrantToken,
    TaxToken,
    TrapToken
} from "../utils/EvilTokens.sol";

/// @dev KawalRouter against hostile tokens (PRD 4.15) plus fuzzing of amounts, taxes and probe sizes.
contract KawalRouterHostileTest is RouterFixture {
    TaxToken internal tax;
    TrapToken internal trap;

    function setUp() public override {
        super.setUp();
        tax = new TaxToken(1000); // 10% on every transfer
        _pool(address(wqie), 10_000e18, address(tax), 1_000_000e18);
        trap = new TrapToken(address(this));
        address trapPair = _pool(address(wqie), 10_000e18, address(trap), 1_000_000e18);
        trap.setPair(trapPair);
    }

    // ----- taxed token -----

    function test_buyTaxRefused() public {
        vm.prank(USER);
        vm.expectRevert(abi.encodeWithSelector(KawalRouter.TaxTooHigh.selector, uint16(1000), uint16(500)));
        kr.buy{value: 10e18}(_path(address(wqie), address(tax)), _guard(0, 500, 10_000, 0, 0), TO, _deadline());
    }

    function test_buyTaxMeasuredAndThirdTaxCaughtAtRecipient() public {
        address[] memory path = _path(address(wqie), address(tax));
        uint256 quote = _quote(10e18, path);
        uint256 received = quote - quote / 10;
        vm.prank(USER);
        KawalRouter.Result memory r = kr.buy{value: 10e18}(path, _guard(0, 1500, 10_000, 0, 0), TO, _deadline());
        assertEq(r.buyTaxBps, 1000);
        // The transfer from KawalRouter to `to` is taxed again; `delivered` is what `to` really got.
        assertEq(r.delivered, received - received / 10);
        assertEq(tax.balanceOf(TO), r.delivered);
        _assertClean(address(tax));

        vm.prank(USER);
        vm.expectPartialRevert(KawalRouter.MinOut.selector);
        kr.buy{value: 10e18}(path, _guard(received, 1500, 10_000, 0, 0), TO, _deadline());
    }

    function test_deliveryTaxedToNothingRefusedByMinOut() public {
        // The pool sends untaxed, so the buy measures no tax; every other transfer, the one to `to` included,
        // burns the whole amount. Only `minOut` can see that nothing arrives.
        tax.setExempt(factory.getPair(address(wqie), address(tax)), true);
        tax.setTax(10_000);
        address[] memory path = _path(address(wqie), address(tax));
        vm.prank(USER);
        vm.expectRevert(abi.encodeWithSelector(KawalRouter.MinOut.selector, uint256(0), uint256(1)));
        kr.buy{value: 10e18}(path, _guard(1, 0, 10_000, 0, 0), TO, _deadline());

        vm.prank(USER);
        KawalRouter.Result memory r = kr.buy{value: 10e18}(path, _guard(0, 0, 10_000, 0, 0), TO, _deadline());
        assertEq(r.buyTaxBps, 0);
        assertEq(r.delivered, 0);
        assertEq(tax.balanceOf(TO), 0);
        _assertClean(address(tax));
    }

    function test_buyProbeMeasuresSellTaxAndReturnsQie() public {
        uint256 userBefore = USER.balance;
        vm.prank(USER);
        KawalRouter.Result memory r =
            kr.buy{value: 10e18}(_path(address(wqie), address(tax)), _guard(0, 1500, 10_000, 500, 0), TO, _deadline());
        assertApproxEqAbs(r.sellTaxBps, 1000, 5);
        uint256 back = USER.balance + 10e18 - userBefore;
        assertGt(back, 0, "trial sell QIE goes back to the caller");
        _assertClean(address(tax));
    }

    function test_buyProbeSellTaxRefused() public {
        tax.setTax(0);
        tax.setSellTax(factory.getPair(address(wqie), address(tax)), 3000);
        vm.prank(USER);
        vm.expectPartialRevert(KawalRouter.TaxTooHigh.selector);
        kr.buy{value: 10e18}(_path(address(wqie), address(tax)), _guard(0, 450, 10_000, 500, 0), TO, _deadline());
        // The same buy without the trial sell cannot see the sell tax.
        vm.prank(USER);
        KawalRouter.Result memory r =
            kr.buy{value: 10e18}(_path(address(wqie), address(tax)), _guard(0, 450, 10_000, 0, 0), TO, _deadline());
        assertEq(r.buyTaxBps, 0);
    }

    function test_sellTaxCountsBothTransfers() public {
        tax.mint(USER, 1000e18);
        address[] memory path = _path(address(tax), address(wqie));
        vm.startPrank(USER);
        tax.approve(address(kr), 1000e18);
        vm.expectPartialRevert(KawalRouter.TaxTooHigh.selector);
        kr.sell(1000e18, path, _guard(0, 1000, 10_000, 0, 0), TO, _deadline());
        KawalRouter.Result memory r = kr.sell(1000e18, path, _guard(0, 2000, 10_000, 0, 0), TO, _deadline());
        vm.stopPrank();
        // 10% when pulled from the user and 10% again into the pool: about 19%.
        assertApproxEqAbs(r.sellTaxBps, 1900, 5);
        assertEq(TO.balance, r.delivered);
        _assertClean(address(tax));
    }

    // ----- sell trap -----

    function test_trapBuyWithoutProbeGoesThrough() public {
        vm.prank(USER);
        KawalRouter.Result memory r =
            kr.buy{value: 10e18}(_path(address(wqie), address(trap)), _open(), TO, _deadline());
        assertGt(r.delivered, 0);
        _assertClean(address(trap));
    }

    function test_trapRefusedByProbe() public {
        vm.prank(USER);
        vm.expectRevert(KawalRouter.SellProbeFailed.selector);
        kr.buy{value: 10e18}(_path(address(wqie), address(trap)), _guard(0, 10_000, 10_000, 100, 0), TO, _deadline());
    }

    function test_trapProbeOnSwapRefused() public {
        usdc.mint(USER, 100e6);
        vm.startPrank(USER);
        usdc.approve(address(kr), 100e6);
        vm.expectRevert(KawalRouter.SellProbeFailed.selector);
        kr.swap(
            100e6,
            _path(address(usdc), address(wqie), address(trap)),
            _guard(0, 10_000, 10_000, 100, 0),
            TO,
            _deadline()
        );
        vm.stopPrank();
    }

    function test_probeTooSmallToProveAnythingRefused() public {
        vm.prank(USER);
        vm.expectRevert(KawalRouter.SellProbeFailed.selector);
        kr.buy{value: 1e15}(_path(address(wqie), address(usdc)), _guard(0, 10_000, 10_000, 100, 0), TO, _deadline());
    }

    function test_swapProbeReturnsInputTokenToCaller() public {
        usdc.mint(USER, 3000e6);
        vm.startPrank(USER);
        usdc.approve(address(kr), 3000e6);
        KawalRouter.Result memory r =
            kr.swap(3000e6, _path(address(usdc), address(weth)), _guard(0, 100, 10_000, 500, 0), TO, _deadline());
        vm.stopPrank();
        assertGt(usdc.balanceOf(USER), 0, "trial sell USDC goes back to the caller");
        assertLe(r.sellTaxBps, 100);
        _assertClean(address(usdc));
        _assertClean(address(weth));
    }

    // ----- re-entry, odd return values, rebase -----

    function test_reentryFromTransferHookBlocked() public {
        ReentrantToken re = new ReentrantToken();
        address pair = _pool(address(wqie), 10_000e18, address(re), 1_000_000e18);
        bytes memory payload = abi.encodeCall(
            KawalRouter.sell, (1, _path(address(re), address(wqie)), _open(), address(re), block.timestamp)
        );
        re.arm(pair, address(kr), payload);
        vm.prank(USER);
        KawalRouter.Result memory r = kr.buy{value: 10e18}(_path(address(wqie), address(re)), _open(), TO, _deadline());
        assertTrue(re.attempted());
        assertFalse(re.reentered());
        assertEq(bytes4(re.reason()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertGt(r.delivered, 0);
        _assertClean(address(re));
    }

    function test_falseReturnRefused() public {
        FalseReturnToken f = new FalseReturnToken();
        _pool(address(wqie), 10_000e18, address(f), 1_000_000e18);
        f.mint(USER, 100e18);
        f.setFailing(true);
        vm.startPrank(USER);
        f.approve(address(kr), 100e18);
        vm.expectRevert(abi.encodeWithSelector(SafeERC20.SafeERC20FailedOperation.selector, address(f)));
        kr.sell(100e18, _path(address(f), address(wqie)), _open(), TO, _deadline());
        vm.stopPrank();
    }

    function test_noReturnTokenBuyAndSell() public {
        NoReturnToken nr = new NoReturnToken();
        _pool(address(wqie), 10_000e18, address(nr), 1_000_000e6);
        vm.prank(USER);
        KawalRouter.Result memory r =
            kr.buy{value: 10e18}(_path(address(wqie), address(nr)), _open(), USER, _deadline());
        assertEq(nr.balanceOf(USER), r.delivered);
        _assertClean(address(nr));

        vm.startPrank(USER);
        nr.approve(address(kr), r.delivered);
        r = kr.sell(r.delivered, _path(address(nr), address(wqie)), _open(), TO, _deadline());
        vm.stopPrank();
        assertGt(TO.balance, 0);
        _assertClean(address(nr));
    }

    function test_rebaseDownDuringBuyCountsAsTax() public {
        RebaseDownToken rb = new RebaseDownToken();
        address pair = factory.createPair(address(wqie), address(rb));
        rb.arm(pair, 0);
        _pool(address(wqie), 10_000e18, address(rb), 1_000_000e18);
        rb.arm(pair, 1000); // every holder loses 10% right after the pool pays out
        address[] memory path = _path(address(wqie), address(rb));
        vm.prank(USER);
        vm.expectPartialRevert(KawalRouter.TaxTooHigh.selector);
        kr.buy{value: 10e18}(path, _guard(0, 500, 10_000, 0, 0), TO, _deadline());

        vm.prank(USER);
        KawalRouter.Result memory r = kr.buy{value: 10e18}(path, _guard(0, 1500, 10_000, 0, 0), TO, _deadline());
        assertApproxEqAbs(r.buyTaxBps, 1000, 1);
        assertEq(rb.balanceOf(TO), r.delivered);
        _assertClean(address(rb));
    }

    // ----- fuzz -----

    function testFuzz_buyLeavesNothingBehind(uint256 value, uint256 taxBps, uint16 probe) public {
        value = bound(value, 1e17, 1000e18);
        tax.setTax(bound(taxBps, 0, 3000));
        probe = uint16(bound(probe, 0, 500));
        vm.prank(USER);
        KawalRouter.Result memory r = kr.buy{value: value}(
            _path(address(wqie), address(tax)), _guard(0, 10_000, 10_000, probe, 0), TO, _deadline()
        );
        assertEq(tax.balanceOf(TO), r.delivered);
        assertApproxEqAbs(r.buyTaxBps, tax.taxBps(), 1);
        _assertClean(address(tax));
    }

    function testFuzz_sellLeavesNothingBehind(uint256 amount, uint256 taxBps) public {
        amount = bound(amount, 1e18, 100_000e18);
        tax.setTax(bound(taxBps, 0, 3000));
        tax.mint(USER, amount);
        vm.startPrank(USER);
        tax.approve(address(kr), amount);
        KawalRouter.Result memory r = kr.sell(amount, _path(address(tax), address(wqie)), _open(), TO, _deadline());
        vm.stopPrank();
        assertEq(TO.balance, r.delivered);
        assertEq(tax.allowance(USER, address(kr)), 0);
        _assertClean(address(tax));
    }

    function testFuzz_minOutIsAFloor(uint256 value, uint256 minOut) public {
        value = bound(value, 1e15, 1000e18);
        address[] memory path = _path(address(wqie), address(usdc));
        uint256 expected = _quote(value, path);
        minOut = bound(minOut, 0, expected * 2);
        vm.prank(USER);
        if (minOut > expected) vm.expectRevert(abi.encodeWithSelector(KawalRouter.MinOut.selector, expected, minOut));
        kr.buy{value: value}(path, _guard(minOut, 10_000, 10_000, 0, 0), TO, _deadline());
    }
}
