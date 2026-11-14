// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {KawalRouter} from "../../src/KawalRouter.sol";
import {FixtureTokens} from "../utils/FixtureTokens.sol";
import {MockDexRouter} from "../utils/DexMocks.sol";
import {NoReturnToken, TaxToken, TrapToken} from "../utils/EvilTokens.sol";

/// @dev Drives KawalRouter with random buys, sells and swaps over plain, taxed, trapped, no-return and fixture
///      tokens, with random guards and recipients. Calls that revert are expected and ignored; the point is the state
///      left behind.
contract RouterHandler is Test {
    KawalRouter internal immutable kr;
    MockDexRouter internal immutable dex;
    address internal immutable wqie;
    address[] internal tokens;
    address[] internal mintable;
    address[] internal recipients;

    address internal constant ACTOR = address(0xDE30);

    uint256 public calls;
    uint256 public succeeded;
    uint256 public reverted;

    constructor(KawalRouter kr_, MockDexRouter dex_, address wqie_, address[] memory tokens_, address[] memory mint_) {
        (kr, dex, wqie, tokens, mintable) = (kr_, dex_, wqie_, tokens_, mint_);
        recipients.push(ACTOR);
        recipients.push(address(0xB0B));
    }

    function buy(uint256 tokenSeed, uint256 value, uint16 maxTax, uint16 maxDev, uint16 probe, uint256 toSeed)
        external
    {
        address token = tokens[tokenSeed % tokens.length];
        value = bound(value, 1e15, 100e18);
        vm.deal(ACTOR, value);
        address[] memory path = _path(wqie, token);
        _record(
            ACTOR,
            abi.encodeCall(KawalRouter.buy, (path, _g(maxTax, maxDev, probe), _to(toSeed), block.timestamp + 60)),
            value
        );
    }

    function sell(uint256 tokenSeed, uint256 amount, uint16 maxTax, uint16 maxDev, uint256 toSeed) external {
        address token = mintable[tokenSeed % mintable.length];
        amount = bound(amount, 1e6, 1_000e18);
        _mint(token, amount);
        address[] memory path = _path(token, wqie);
        _record(
            ACTOR,
            abi.encodeCall(KawalRouter.sell, (amount, path, _g(maxTax, maxDev, 0), _to(toSeed), block.timestamp + 60)),
            0
        );
    }

    /// @dev Sells whatever the actor already holds of any token, fixture tokens included (those must fail).
    function sellHeld(uint256 tokenSeed, uint256 share, uint256 toSeed) external {
        address token = tokens[tokenSeed % tokens.length];
        uint256 amount = (IERC20(token).balanceOf(ACTOR) * bound(share, 1, 100)) / 100;
        if (amount == 0) return;
        _approve(token, amount);
        address[] memory path = _path(token, wqie);
        _record(
            ACTOR,
            abi.encodeCall(KawalRouter.sell, (amount, path, _g(10_000, 10_000, 0), _to(toSeed), block.timestamp + 60)),
            0
        );
    }

    function swap(uint256 inSeed, uint256 outSeed, uint256 amount, uint16 maxTax, uint16 probe, uint256 toSeed)
        external
    {
        address tokenIn = mintable[inSeed % mintable.length];
        address tokenOut = tokens[outSeed % tokens.length];
        if (tokenIn == tokenOut) return;
        amount = bound(amount, 1e6, 1_000e18);
        _mint(tokenIn, amount);
        address[] memory path = new address[](3);
        (path[0], path[1], path[2]) = (tokenIn, wqie, tokenOut);
        _record(
            ACTOR,
            abi.encodeCall(
                KawalRouter.swap, (amount, path, _g(maxTax, 10_000, probe), _to(toSeed), block.timestamp + 60)
            ),
            0
        );
    }

    function _record(address actor, bytes memory data, uint256 value) private {
        ++calls;
        vm.prank(actor);
        (bool ok,) = address(kr).call{value: value}(data);
        if (ok) ++succeeded;
        else ++reverted;
    }

    function _mint(address token, uint256 amount) private {
        (bool ok,) = token.call(abi.encodeWithSignature("mint(address,uint256)", ACTOR, amount));
        require(ok, "handler: mint");
        _approve(token, amount);
    }

    /// @dev Resets to 0 first: USDT-style tokens refuse to change a non-zero allowance.
    function _approve(address token, uint256 amount) private returns (bool ok) {
        vm.prank(ACTOR);
        (ok,) = token.call(abi.encodeWithSignature("approve(address,uint256)", address(kr), 0));
        vm.prank(ACTOR);
        (bool ok2,) = token.call(abi.encodeWithSignature("approve(address,uint256)", address(kr), amount));
        ok = ok && ok2;
        require(ok, "handler: approve");
    }

    function _g(uint16 maxTax, uint16 maxDev, uint16 probe) private pure returns (KawalRouter.Guard memory) {
        // Half of the calls turn the oracle check off, so unpriced tokens reach the swap.
        uint16 dev = maxDev % 2 == 0 ? 10_000 : uint16(bound(maxDev, 0, 10_000));
        return KawalRouter.Guard(0, uint16(bound(maxTax, 0, 10_000)), dev, uint16(bound(probe, 0, 500)), 3600);
    }

    function _to(uint256 seed) private view returns (address) {
        return recipients[seed % recipients.length];
    }

    function _path(address a, address b) private pure returns (address[] memory p) {
        p = new address[](2);
        (p[0], p[1]) = (a, b);
    }
}

/// @dev PRD 4.3 invariant: after every successful or failed call, KawalRouter holds no QIE, no WQIE, no token
///      and no approval to the DEX router.
contract KawalRouterInvariantTest is FixtureTokens {
    RouterHandler internal handler;
    address[] internal all;

    function setUp() public override {
        super.setUp();
        _deployFixtures();
        TaxToken tax = new TaxToken(1000);
        _pool(address(wqie), 10_000e18, address(tax), 1_000_000e18);
        TrapToken trap = new TrapToken(address(this));
        trap.setPair(_pool(address(wqie), 10_000e18, address(trap), 1_000_000e18));
        NoReturnToken nr = new NoReturnToken();
        _pool(address(wqie), 10_000e18, address(nr), 1_000_000e6);
        _pool(address(wqie), 1_000_000e18, address(weth), 1_000e18);

        address[] memory mint = new address[](5);
        (mint[0], mint[1], mint[2], mint[3], mint[4]) =
        (address(usdc), address(weth), address(tax), address(trap), address(nr));
        all = new address[](7);
        for (uint256 i; i < 5; ++i) {
            all[i] = mint[i];
        }
        (all[5], all[6]) = (address(fxTax), address(fxTrap));

        handler = new RouterHandler(kr, dex, address(wqie), all, mint);
        targetContract(address(handler));
    }

    function invariant_routerHoldsNothing() public view {
        assertEq(address(kr).balance, 0, "QIE left in KawalRouter");
        assertEq(wqie.balanceOf(address(kr)), 0, "WQIE left in KawalRouter");
        assertEq(wqie.allowance(address(kr), address(dex)), 0, "WQIE approval left");
        for (uint256 i; i < all.length; ++i) {
            assertEq(IERC20(all[i]).balanceOf(address(kr)), 0, "token left in KawalRouter");
            assertEq(IERC20(all[i]).allowance(address(kr), address(dex)), 0, "approval left to the DEX router");
        }
    }

    /// @dev Guards against a vacuous run: both outcomes must have been exercised.
    function afterInvariant() public {
        emit log_named_uint("router calls succeeded", handler.succeeded());
        emit log_named_uint("router calls reverted", handler.reverted());
        assertGt(handler.succeeded(), 0, "no call succeeded");
        assertGt(handler.reverted(), 0, "no call reverted");
    }
}
