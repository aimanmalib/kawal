// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/console2.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {KawalRouter} from "../../src/KawalRouter.sol";
import {KawalFixtureToken} from "../../src/KawalFixtureToken.sol";
import {Test} from "forge-std/Test.sol";
import {KawalDeployment} from "../../script/KawalDeployment.sol";
import {IQiedexRouter} from "../../script/IQiedexRouter.sol";

/// @notice KawalRouter and the fixture tokens deployed on a fork of QIE mainnet, wired from config/mainnet.json
///         exactly as the deploy script will wire them. Needs network; not part of the offline gate.
///         Run: scripts/fork-tests.sh
abstract contract KawalForkBase is Test, KawalDeployment {
    KawalRouter internal kr;
    IQiedexRouter internal qiedex;
    address internal wqie;
    address internal qusdc;

    address internal constant USER = address(0xA11CE);
    address internal constant DEMO = address(0xDE30);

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

    /// @dev Deploys a fixture token the way script/Deploy.s.sol does (this test = deployer) and seeds its pool.
    function _fixture(string memory name, string memory symbol, uint16 taxBps) internal returns (KawalFixtureToken t) {
        t = _deployFixture(name, symbol, taxBps, address(kr), DEMO);
        vm.deal(address(this), FIXTURE_QIE);
        _seedPool(t, address(this));
        assertEq(t.allowance(address(this), address(qiedex)), 0, "pool took the whole approval");
    }

    function _assertClean(address t) internal view {
        assertEq(address(kr).balance, 0, "QIE left in KawalRouter");
        assertEq(IERC20(wqie).balanceOf(address(kr)), 0, "WQIE left in KawalRouter");
        assertEq(IERC20(t).balanceOf(address(kr)), 0, "token left in KawalRouter");
        assertEq(IERC20(t).allowance(address(kr), address(qiedex)), 0, "approval left to QIEDEX");
    }

    receive() external payable {}
}
