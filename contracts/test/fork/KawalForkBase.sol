// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/console2.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {KawalRouter} from "../../src/KawalRouter.sol";
import {KawalFixtureToken} from "../../src/KawalFixtureToken.sol";
import {MainnetConfig} from "../utils/MainnetConfig.sol";

interface IQiedexRouter {
    function getAmountsOut(uint256 amountIn, address[] calldata path) external view returns (uint256[] memory);
    function addLiquidityETH(
        address token,
        uint256 amountTokenDesired,
        uint256 amountTokenMin,
        uint256 amountETHMin,
        address to,
        uint256 deadline
    ) external payable returns (uint256, uint256, uint256);
    function swapExactETHForTokensSupportingFeeOnTransferTokens(
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external payable;
    function swapExactTokensForETHSupportingFeeOnTransferTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external;
}

/// @notice KawalRouter and the fixture tokens deployed on a fork of QIE mainnet, wired from config/mainnet.json
///         exactly as the deploy script will wire them. Needs network; not part of the offline gate.
///         Run: scripts/fork-tests.sh
abstract contract KawalForkBase is MainnetConfig {
    KawalRouter internal kr;
    IQiedexRouter internal qiedex;
    address internal wqie;
    address internal qusdc;

    address internal constant USER = address(0xA11CE);
    address internal constant DEMO = address(0xDE30);
    /// @dev Liquidity per fixture pool (PRD 4.3 D: 5 QIE each).
    uint256 internal constant FIXTURE_QIE = 5 ether;
    uint256 internal constant FIXTURE_SUPPLY = 1_000_000_000 ether;
    uint256 internal constant FIXTURE_POOL_TOKENS = 100_000_000 ether;

    /// @dev 0 = latest block.
    function forkBlock() internal view virtual returns (uint256);

    function setUp() public virtual {
        loadConfig();
        uint256 n = forkBlock();
        if (n == 0) vm.createSelectFork(rpcUrl());
        else vm.createSelectFork(rpcUrl(), n);
        assertEq(block.chainid, cfgUint(".chainId"), "fork chain id");
        console2.log("fork block", block.number);

        qiedex = IQiedexRouter(cfgAddress(".qiedex.router"));
        wqie = token("wqie");
        qusdc = token("qusdc");
        kr = _deployRouter();
        vm.deal(USER, 1_000 ether);
        vm.deal(DEMO, 100 ether);
    }

    function _deployRouter() internal returns (KawalRouter) {
        string[] memory feedIds = vm.parseJsonKeys(cfg, ".oracle.tokenFeeds");
        address[] memory feedTokens = new address[](feedIds.length);
        address[] memory feeds = new address[](feedIds.length);
        for (uint256 i; i < feedIds.length; ++i) {
            feedTokens[i] = token(feedIds[i]);
            string memory symbol = cfgString(string.concat(".oracle.tokenFeeds.", feedIds[i]));
            feeds[i] = cfgAddress(string.concat(".oracle.feeds.", symbol));
        }
        string[] memory stableIds = vm.parseJsonStringArray(cfg, ".stables");
        address[] memory stables = new address[](stableIds.length);
        for (uint256 i; i < stableIds.length; ++i) {
            stables[i] = token(stableIds[i]);
        }
        return
            new KawalRouter(
                cfgAddress(".qiedex.router"), cfgAddress(".qiedex.factory"), wqie, feedTokens, feeds, stables
            );
    }

    /// @dev Deploys a fixture token the way PRD 4.3 D does (this test = deployer) and seeds its pool on QIEDEX.
    function _fixture(string memory name, string memory symbol, uint16 taxBps) internal returns (KawalFixtureToken t) {
        address[] memory receivers = new address[](2);
        (receivers[0], receivers[1]) = (address(kr), DEMO);
        t = new KawalFixtureToken(
            name, symbol, taxBps, FIXTURE_SUPPLY, cfgAddress(".qiedex.factory"), wqie, receivers, new address[](0)
        );
        t.approve(address(qiedex), FIXTURE_POOL_TOKENS);
        vm.deal(address(this), FIXTURE_QIE);
        qiedex.addLiquidityETH{value: FIXTURE_QIE}(
            address(t), FIXTURE_POOL_TOKENS, 0, 0, address(this), block.timestamp + 60
        );
        assertEq(t.allowance(address(this), address(qiedex)), 0, "pool took the whole approval");
    }

    function _path(address a, address b) internal pure returns (address[] memory p) {
        p = new address[](2);
        (p[0], p[1]) = (a, b);
    }

    function _quote(uint256 amount, address[] memory path) internal view returns (uint256) {
        uint256[] memory outs = qiedex.getAmountsOut(amount, path);
        return outs[outs.length - 1];
    }

    function _assertClean(address t) internal view {
        assertEq(address(kr).balance, 0, "QIE left in KawalRouter");
        assertEq(IERC20(wqie).balanceOf(address(kr)), 0, "WQIE left in KawalRouter");
        assertEq(IERC20(t).balanceOf(address(kr)), 0, "token left in KawalRouter");
        assertEq(IERC20(t).allowance(address(kr), address(qiedex)), 0, "approval left to QIEDEX");
    }

    receive() external payable {}
}
