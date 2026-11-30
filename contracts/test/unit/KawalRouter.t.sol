// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {KawalRouter} from "../../src/KawalRouter.sol";
import {RouterFixture} from "../utils/RouterFixture.sol";
import {MockToken} from "../utils/DexMocks.sol";
import {MockFeed} from "../utils/LensMocks.sol";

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

    // One rejected constructor input per test: forge coverage records only the first expected constructor revert of
    // a test, so a combined test would leave the later checks unmeasured.

    function test_constructorRejectsZeroDexAddresses() public {
        address[] memory none = new address[](0);
        vm.expectRevert(KawalRouter.ZeroAddress.selector);
        new KawalRouter(address(0), address(factory), address(wqie), none, none, none);
        vm.expectRevert(KawalRouter.ZeroAddress.selector);
        new KawalRouter(address(dex), address(0), address(wqie), none, none, none);
        vm.expectRevert(KawalRouter.ZeroAddress.selector);
        new KawalRouter(address(dex), address(factory), address(0), none, none, none);
    }

    function test_constructorRejectsFeedListsOfDifferentLengths() public {
        address[] memory none = new address[](0);
        vm.expectRevert(KawalRouter.LengthMismatch.selector);
        new KawalRouter(address(dex), address(factory), address(wqie), new address[](1), none, none);
    }

    function test_constructorRejectsZeroFeedTokenOrFeed() public {
        address[] memory none = new address[](0);
        address[] memory tokens = new address[](1);
        address[] memory feeds = new address[](1);
        feeds[0] = address(qieFeed); // a feed for no token
        vm.expectRevert(KawalRouter.ZeroAddress.selector);
        new KawalRouter(address(dex), address(factory), address(wqie), tokens, feeds, none);
        (tokens[0], feeds[0]) = (address(wqie), address(0)); // a token without a feed
        vm.expectRevert(KawalRouter.ZeroAddress.selector);
        new KawalRouter(address(dex), address(factory), address(wqie), tokens, feeds, none);
    }

    function test_constructorRejectsZeroStable() public {
        address[] memory none = new address[](0);
        vm.expectRevert(KawalRouter.ZeroAddress.selector);
        new KawalRouter(address(dex), address(factory), address(wqie), none, none, new address[](1));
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

    function test_oracleScalesFeedWithMoreThan18Decimals() public {
        // USD 0.05 from a 24-decimal feed is the fixture's 8-decimal price, so the measured deviation must match.
        (uint16 viaFixture, uint16 viaWide) = _devWithQieFeed(new MockFeed(5e22, T0, 24));
        assertEq(viaWide, viaFixture);
        assertGe(viaWide, 30);
    }

    /// Any feed precision from 2 to 36 decimals stating the same price gives the same oracle deviation.
    function testFuzz_oracleDeviationDoesNotDependOnFeedDecimals(uint8 dec) public {
        dec = uint8(bound(dec, 2, 36));
        (uint16 viaFixture, uint16 viaOther) = _devWithQieFeed(new MockFeed(int256(5 * 10 ** (dec - 2)), T0, dec));
        assertEq(viaOther, viaFixture);
    }

    // ----- minOut and receive -----

    function test_minOutRefused() public {
        address[] memory path = _path(address(wqie), address(usdc));
        uint256 quote = _quote(100e18, path);
        vm.prank(USER);
        vm.expectRevert(abi.encodeWithSelector(KawalRouter.MinOut.selector, quote, quote + 1));
        kr.buy{value: 100e18}(path, _guard(quote + 1, 10_000, 10_000, 0, 0), TO, _deadline());
    }

    function test_sellMinOutRefused() public {
        usdc.mint(USER, 10e6);
        address[] memory path = _path(address(usdc), address(wqie));
        uint256 quote = _quote(10e6, path);
        vm.startPrank(USER);
        usdc.approve(address(kr), 10e6);
        vm.expectRevert(abi.encodeWithSelector(KawalRouter.MinOut.selector, quote, quote + 1));
        kr.sell(10e6, path, _guard(quote + 1, 10_000, 10_000, 0, 0), TO, _deadline());
        vm.stopPrank();
        assertEq(usdc.balanceOf(USER), 10e6, "the caller keeps the tokens");
    }

    function test_sellCountsOnlyWhatTheRecipientKeeps() public {
        address sink = address(0x5111C);
        ForwardsQie forwarder = new ForwardsQie(payable(sink));
        usdc.mint(USER, 20e6);
        address[] memory path = _path(address(usdc), address(wqie));
        vm.startPrank(USER);
        usdc.approve(address(kr), 20e6);
        // The QIE reaches the recipient but leaves it in the same call, so nothing counts as delivered.
        vm.expectRevert(abi.encodeWithSelector(KawalRouter.MinOut.selector, uint256(0), uint256(1)));
        kr.sell(10e6, path, _guard(1, 10_000, 10_000, 0, 0), address(forwarder), _deadline());
        // Without a floor the sell goes through and reports zero delivered.
        KawalRouter.Result memory r = kr.sell(10e6, path, _open(), address(forwarder), _deadline());
        vm.stopPrank();
        assertEq(r.delivered, 0);
        assertEq(address(forwarder).balance, 0);
        assertGt(sink.balance, 0, "the QIE went on to the sink");
        assertEq(usdc.balanceOf(USER), 10e6, "the refused sell took nothing");
        _assertClean(address(usdc));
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

    /// @dev `oracleDevBps` of the same QIE → USDC buy through `kr` and through a router whose QIE feed is `feed`,
    ///      both from the same pool state.
    function _devWithQieFeed(MockFeed feed) internal returns (uint16 viaFixture, uint16 viaOther) {
        address[] memory feedTokens = new address[](1);
        address[] memory feeds = new address[](1);
        (feedTokens[0], feeds[0]) = (address(wqie), address(feed));
        address[] memory stables = new address[](1);
        stables[0] = address(usdc);
        KawalRouter other = new KawalRouter(address(dex), address(factory), address(wqie), feedTokens, feeds, stables);
        address[] memory path = _path(address(wqie), address(usdc));
        KawalRouter.Guard memory g = _guard(0, 0, 50, 0, 3600);
        uint256 state = vm.snapshotState();
        vm.prank(USER);
        viaFixture = kr.buy{value: 100e18}(path, g, TO, _deadline()).oracleDevBps;
        vm.revertToState(state);
        vm.prank(USER);
        viaOther = other.buy{value: 100e18}(path, g, TO, _deadline()).oracleDevBps;
    }
}

/// @dev A recipient contract without `receive`: any QIE sent to it reverts.
contract RejectsQie {}

/// @dev A recipient contract that passes every QIE it receives straight on, so its own balance never grows.
contract ForwardsQie {
    address payable internal immutable SINK;

    constructor(address payable sink) {
        SINK = sink;
    }

    receive() external payable {
        (bool ok,) = SINK.call{value: msg.value}("");
        require(ok, "forward failed");
    }
}
