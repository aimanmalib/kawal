// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {KawalRouter} from "../../src/KawalRouter.sol";
import {MockDexFactory, MockDexPair, MockDexRouter, MockToken, MockWQIE} from "./DexMocks.sol";
import {MockFeed} from "./LensMocks.sol";

/// @dev Shared setup: a mock QIEDEX with WQIE/USDC (stable) and WETH/USDC pools, two USD feeds and a KawalRouter.
///      QIE is priced at USD 0.05 by its feed and by the WQIE/USDC pool, ETH at USD 3000.
abstract contract RouterFixture is Test {
    MockWQIE internal wqie;
    MockDexFactory internal factory;
    MockDexRouter internal dex;
    MockToken internal usdc;
    MockToken internal weth;
    MockFeed internal qieFeed;
    MockFeed internal ethFeed;
    KawalRouter internal kr;

    address internal constant USER = address(0xA11CE);
    address internal constant TO = address(0xB0B);
    uint256 internal constant T0 = 1_800_000_000;

    function setUp() public virtual {
        vm.warp(T0);
        wqie = new MockWQIE();
        factory = new MockDexFactory();
        dex = new MockDexRouter(factory, wqie);
        usdc = new MockToken("USDC", 6);
        weth = new MockToken("WETH", 18);
        qieFeed = new MockFeed(5_000_000, T0, 8);
        ethFeed = new MockFeed(3000e8, T0, 8);

        _pool(address(wqie), 1_000_000e18, address(usdc), 50_000e6);
        _pool(address(weth), 100e18, address(usdc), 300_000e6);

        address[] memory feedTokens = new address[](2);
        address[] memory feeds = new address[](2);
        (feedTokens[0], feeds[0]) = (address(wqie), address(qieFeed));
        (feedTokens[1], feeds[1]) = (address(weth), address(ethFeed));
        address[] memory stables = new address[](1);
        stables[0] = address(usdc);
        kr = new KawalRouter(address(dex), address(factory), address(wqie), feedTokens, feeds, stables);

        vm.deal(USER, 1_000_000e18);
    }

    // ----- helpers -----

    function _pool(address a, uint256 amountA, address b, uint256 amountB) internal returns (address pair) {
        pair = factory.getPair(a, b);
        if (pair == address(0)) pair = factory.createPair(a, b);
        _fund(a, pair, amountA);
        _fund(b, pair, amountB);
        MockDexPair(pair).sync();
    }

    function _fund(address token, address to, uint256 amount) internal {
        if (token == address(wqie)) {
            vm.deal(address(this), amount);
            wqie.deposit{value: amount}();
            wqie.transfer(to, amount);
            return;
        }
        (bool ok,) = token.call(abi.encodeWithSignature("mint(address,uint256)", to, amount));
        require(ok, "fixture: mint");
    }

    function _guard(uint256 minOut, uint16 maxTax, uint16 maxDev, uint16 probe, uint32 maxAge)
        internal
        pure
        returns (KawalRouter.Guard memory)
    {
        return KawalRouter.Guard(minOut, maxTax, maxDev, probe, maxAge);
    }

    /// @dev No checks except the path and the amounts: tax and oracle limits wide open, no probe.
    function _open() internal pure returns (KawalRouter.Guard memory) {
        return _guard(0, 10_000, 10_000, 0, 0);
    }

    function _path(address a, address b) internal pure returns (address[] memory p) {
        p = new address[](2);
        (p[0], p[1]) = (a, b);
    }

    function _path(address a, address b, address c) internal pure returns (address[] memory p) {
        p = new address[](3);
        (p[0], p[1], p[2]) = (a, b, c);
    }

    function _deadline() internal view returns (uint256) {
        return block.timestamp + 60;
    }

    function _quote(uint256 amount, address[] memory path) internal view returns (uint256) {
        uint256[] memory outs = dex.getAmountsOut(amount, path);
        return outs[outs.length - 1];
    }

    /// @dev Invariant after every call: no QIE, no token balance and no router approval left in KawalRouter.
    function _assertClean(address token) internal view {
        assertEq(address(kr).balance, 0, "QIE left in KawalRouter");
        assertEq(IERC20(token).balanceOf(address(kr)), 0, "token left in KawalRouter");
        assertEq(IERC20(token).allowance(address(kr), address(dex)), 0, "approval left to the DEX router");
        assertEq(wqie.balanceOf(address(kr)), 0, "WQIE left in KawalRouter");
    }

    receive() external payable {}
}
