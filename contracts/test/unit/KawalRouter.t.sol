// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {KawalRouter} from "../../src/KawalRouter.sol";
import {RouterFixture} from "../utils/RouterFixture.sol";
import {MockToken} from "../utils/DexMocks.sol";

/// @dev Happy paths, input checks, oracle checks and the `minOut` floor of KawalRouter on a mock DEX.
contract KawalRouterTest is RouterFixture {
    event GuardedSwap(
        address indexed user,
        address indexed tokenIn,
        address indexed tokenOut,
        address to,
        uint256 amountIn,
        uint256 delivered,
        uint16 buyTaxBps,
        uint16 sellTaxBps,
        uint16 oracleDevBps,
        uint16 probeBps
    );

    // ----- happy paths -----

    function test_buyDeliversQuoteAndEmits() public {
        address[] memory path = _path(address(wqie), address(usdc));
        uint256 quote = _quote(100e18, path);
        vm.expectEmit(true, true, true, true, address(kr));
        emit GuardedSwap(USER, address(wqie), address(usdc), TO, 100e18, quote, 0, 0, 0, 0);
        vm.prank(USER);
        KawalRouter.Result memory r = kr.buy{value: 100e18}(path, _open(), TO, _deadline());
        assertEq(r.delivered, quote);
        assertEq(usdc.balanceOf(TO), quote);
        assertEq(r.buyTaxBps, 0);
        _assertClean(address(usdc));
    }

    function test_buyThreeHops() public {
        address[] memory path = _path(address(wqie), address(usdc), address(weth));
        uint256 quote = _quote(1000e18, path);
        vm.prank(USER);
        KawalRouter.Result memory r = kr.buy{value: 1000e18}(path, _guard(quote, 0, 100, 0, 3600), TO, _deadline());
        assertEq(r.delivered, quote);
        assertEq(weth.balanceOf(TO), quote);
        assertLt(r.oracleDevBps, 100);
        _assertClean(address(weth));
    }

    function test_sellDeliversQie() public {
        usdc.mint(USER, 10e6);
        address[] memory path = _path(address(usdc), address(wqie));
        uint256 quote = _quote(10e6, path);
        vm.startPrank(USER);
        usdc.approve(address(kr), 10e6);
        KawalRouter.Result memory r = kr.sell(10e6, path, _guard(quote, 0, 100, 0, 3600), TO, _deadline());
        vm.stopPrank();
        assertEq(r.delivered, quote);
        assertEq(TO.balance, quote);
        assertEq(r.sellTaxBps, 0);
        assertEq(usdc.balanceOf(USER), 0);
        _assertClean(address(usdc));
    }

    function test_sellToRecipientThatRejectsQieReverts() public {
        RejectsQie rejecter = new RejectsQie();
        usdc.mint(USER, 10e6);
        address[] memory path = _path(address(usdc), address(wqie));
        vm.startPrank(USER);
        usdc.approve(address(kr), 10e6);
        vm.expectRevert(KawalRouter.NativeTransferFailed.selector);
        kr.sell(10e6, path, _guard(0, 0, 10_000, 0, 0), address(rejecter), _deadline());
        vm.stopPrank();
        assertEq(usdc.balanceOf(USER), 10e6, "the caller keeps the tokens");
        _assertClean(address(usdc));
    }

    function test_swapTokenToToken() public {
        usdc.mint(USER, 3000e6);
        address[] memory path = _path(address(usdc), address(weth));
        uint256 quote = _quote(3000e6, path);
        vm.startPrank(USER);
        usdc.approve(address(kr), 3000e6);
        KawalRouter.Result memory r = kr.swap(3000e6, path, _guard(quote, 0, 200, 0, 3600), TO, _deadline());
        vm.stopPrank();
        assertEq(r.delivered, quote);
        assertEq(weth.balanceOf(TO), quote);
        _assertClean(address(weth));
        _assertClean(address(usdc));
    }

    function test_constructorStoresFeedsAndStables() public view {
        assertEq(kr.feedOf(address(wqie)), address(qieFeed));
        assertEq(kr.feedOf(address(weth)), address(ethFeed));
        assertTrue(kr.isStable(address(usdc)));
        assertFalse(kr.isStable(address(weth)));
        assertEq(address(kr.ROUTER()), address(dex));
        assertEq(kr.FACTORY(), address(factory));
        assertEq(kr.WQIE(), address(wqie));
    }

    function test_constructorRejectsBadInput() public {
        address[] memory none = new address[](0);
        address[] memory one = new address[](1);
        vm.expectRevert(KawalRouter.ZeroAddress.selector);
        new KawalRouter(address(0), address(factory), address(wqie), none, none, none);
        vm.expectRevert(KawalRouter.LengthMismatch.selector);
        new KawalRouter(address(dex), address(factory), address(wqie), one, none, none);
        vm.expectRevert(KawalRouter.ZeroAddress.selector);
        new KawalRouter(address(dex), address(factory), address(wqie), one, one, none);
        vm.expectRevert(KawalRouter.ZeroAddress.selector);
        new KawalRouter(address(dex), address(factory), address(wqie), none, none, one);
    }

    // ----- input checks -----

    function test_expired() public {
        address[] memory path = _path(address(wqie), address(usdc));
        uint256 late = block.timestamp - 1;
        vm.startPrank(USER);
        vm.expectRevert(KawalRouter.Expired.selector);
        kr.buy{value: 1e18}(path, _open(), TO, late);
        vm.expectRevert(KawalRouter.Expired.selector);
        kr.sell(1e6, _path(address(usdc), address(wqie)), _open(), TO, late);
        vm.expectRevert(KawalRouter.Expired.selector);
        kr.swap(1e6, _path(address(usdc), address(weth)), _open(), TO, late);
        vm.stopPrank();
    }

    function test_badPaths() public {
        MockToken lone = new MockToken("LONE", 18);
        address w = address(wqie);
        address u = address(usdc);
        address[] memory one = new address[](1);
        one[0] = w;
        address[] memory four = new address[](4);
        (four[0], four[1], four[2], four[3]) = (w, u, address(weth), u);
        _expectBuyRevert(one, KawalRouter.BadPath.selector);
        _expectBuyRevert(four, KawalRouter.BadPath.selector);
        _expectBuyRevert(_path(w, address(0)), KawalRouter.BadPath.selector);
        _expectBuyRevert(_path(w, w), KawalRouter.BadPath.selector);
        _expectBuyRevert(_path(w, u, w), KawalRouter.BadPath.selector);
        _expectBuyRevert(_path(w, u, u), KawalRouter.BadPath.selector);
        _expectBuyRevert(_path(w, address(lone)), KawalRouter.BadPath.selector); // no pool on the DEX
        _expectBuyRevert(_path(u, w), KawalRouter.BadPath.selector); // buy must start at WQIE
        vm.prank(USER);
        vm.expectRevert(KawalRouter.BadPath.selector);
        kr.sell(1e6, _path(w, u), _open(), TO, _deadline()); // sell must end at WQIE
    }

    function test_zeroAmountAndBadRecipient() public {
        address[] memory path = _path(address(wqie), address(usdc));
        vm.startPrank(USER);
        vm.expectRevert(KawalRouter.ZeroAmount.selector);
        kr.buy{value: 0}(path, _open(), TO, _deadline());
        vm.expectRevert(KawalRouter.ZeroAmount.selector);
        kr.sell(0, _path(address(usdc), address(wqie)), _open(), TO, _deadline());
        vm.expectRevert(KawalRouter.BadRecipient.selector);
        kr.buy{value: 1e18}(path, _open(), address(0), _deadline());
        vm.expectRevert(KawalRouter.BadRecipient.selector);
        kr.buy{value: 1e18}(path, _open(), address(kr), _deadline());
        vm.stopPrank();
    }

    function test_badGuard() public {
        address[] memory path = _path(address(wqie), address(usdc));
        vm.startPrank(USER);
        vm.expectRevert(KawalRouter.BadGuard.selector);
        kr.buy{value: 1e18}(path, _guard(0, 10_000, 10_000, 501, 0), TO, _deadline());
        vm.expectRevert(KawalRouter.BadGuard.selector);
        kr.buy{value: 1e18}(path, _guard(0, 10_001, 10_000, 0, 0), TO, _deadline());
        vm.expectRevert(KawalRouter.BadGuard.selector);
        kr.buy{value: 1e18}(path, _guard(0, 10_000, 10_001, 0, 0), TO, _deadline());
        vm.stopPrank();
    }

    // ----- oracle -----

    function test_oracleDeviationMeasuredAndAllowed() public {
        address[] memory path = _path(address(wqie), address(usdc));
        vm.prank(USER);
        KawalRouter.Result memory r = kr.buy{value: 100e18}(path, _guard(0, 0, 50, 0, 3600), TO, _deadline());
        // 0.3% pool fee plus a tiny price impact: about 30 bps under the feed price.
        assertGe(r.oracleDevBps, 30);
        assertLe(r.oracleDevBps, 31);
    }

    function test_oracleDeviationRefusedWhenPoolIsSkewed() public {
        // Someone dumps QIE into the pool: the pool now pays ~4x less than the feed price.
        _pool(address(wqie), 1_000_000e18, address(usdc), 0);
        address[] memory path = _path(address(wqie), address(usdc));
        vm.prank(USER);
        vm.expectPartialRevert(KawalRouter.OracleDeviation.selector);
        kr.buy{value: 100e18}(path, _guard(0, 0, 500, 0, 3600), TO, _deadline());
    }

    function test_oracleStale() public {
        vm.warp(T0 + 3601);
        address[] memory path = _path(address(wqie), address(usdc));
        vm.prank(USER);
        vm.expectRevert(abi.encodeWithSelector(KawalRouter.OracleStale.selector, address(qieFeed), uint256(3601)));
        kr.buy{value: 1e18}(path, _guard(0, 0, 500, 0, 3600), TO, _deadline());
    }

    function test_noOracleForUnpricedToken() public {
        MockToken odd = new MockToken("ODD", 18);
        _pool(address(wqie), 1000e18, address(odd), 1000e18);
        address[] memory path = _path(address(wqie), address(odd));
        vm.prank(USER);
        vm.expectRevert(abi.encodeWithSelector(KawalRouter.NoOracle.selector, address(odd)));
        kr.buy{value: 1e18}(path, _guard(0, 0, 500, 0, 3600), TO, _deadline());
        // With the oracle check off the same buy goes through.
        vm.prank(USER);
        KawalRouter.Result memory r = kr.buy{value: 1e18}(path, _guard(0, 0, 10_000, 0, 0), TO, _deadline());
        assertGt(r.delivered, 0);
        assertEq(r.oracleDevBps, 0);
    }

    function test_noOracleWhenFeedAnswerIsNotPositive() public {
        qieFeed.setAnswer(0);
        vm.prank(USER);
        vm.expectRevert(abi.encodeWithSelector(KawalRouter.NoOracle.selector, address(wqie)));
        kr.buy{value: 1e18}(_path(address(wqie), address(usdc)), _guard(0, 0, 500, 0, 3600), TO, _deadline());
    }

    // ----- minOut and receive -----

    function test_minOutRefused() public {
        address[] memory path = _path(address(wqie), address(usdc));
        uint256 quote = _quote(100e18, path);
        vm.prank(USER);
        vm.expectRevert(abi.encodeWithSelector(KawalRouter.MinOut.selector, quote, quote + 1));
        kr.buy{value: 100e18}(path, _guard(quote + 1, 10_000, 10_000, 0, 0), TO, _deadline());
    }

    function test_receiveOnlyFromWqieAndRouter() public {
        vm.deal(USER, 1e18);
        vm.prank(USER);
        (bool ok, bytes memory ret) = address(kr).call{value: 1}("");
        assertFalse(ok);
        assertEq(bytes4(ret), KawalRouter.UnexpectedSender.selector);
    }

    function _expectBuyRevert(address[] memory path, bytes4 sel) internal {
        vm.prank(USER);
        vm.expectRevert(sel);
        kr.buy{value: 1e18}(path, _open(), TO, _deadline());
    }
}

/// @dev A recipient contract without `receive`: any QIE sent to it reverts.
contract RejectsQie {}
