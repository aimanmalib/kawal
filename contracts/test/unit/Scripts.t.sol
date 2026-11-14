// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Deploy} from "../../script/Deploy.s.sol";
import {Evidence} from "../../script/Evidence.s.sol";

/// @notice Offline checks of the mainnet scripts' own guards. The full runs are rehearsed on a fork by
///         scripts/contracts-dry-run.sh (needs network).
contract ScriptsTest is Test {
    uint256 internal constant MAINNET = 1990;

    function setUp() public {
        (, uint256 deployerKey) = makeAddrAndKey("deployer");
        (, uint256 demoKey) = makeAddrAndKey("demo");
        vm.setEnv("KAWAL_DEPLOYER_KEY", vm.toString(bytes32(deployerKey)));
        vm.setEnv("KAWAL_DEMO_KEY", vm.toString(bytes32(demoKey)));
        vm.setEnv("KAWAL_ATTESTER_ADDRESS", vm.toString(makeAddr("attester")));
        vm.setEnv("KAWAL_DEMO_ADDRESS", vm.toString(makeAddr("demo")));
        vm.setEnv("KAWAL_ROUTER", vm.toString(makeAddr("router")));
        vm.setEnv("KAWAL_TAX", vm.toString(makeAddr("tax")));
        vm.setEnv("KAWAL_TRAP", vm.toString(makeAddr("trap")));
    }

    function test_deployRefusesAnotherChain() public {
        Deploy d = new Deploy();
        vm.expectRevert(abi.encodeWithSelector(Deploy.WrongChain.selector, block.chainid));
        d.run();
    }

    function test_deployRefusesAnUnderfundedDeployer() public {
        vm.chainId(MAINNET);
        Deploy d = new Deploy();
        // Two fixture pools of 5 QIE, 3 QIE to the attester, 2 QIE to the demo wallet (PRD 4.17).
        vm.deal(makeAddr("deployer"), 14 ether);
        vm.expectRevert(abi.encodeWithSelector(Deploy.ShortBalance.selector, 14 ether, 15 ether));
        d.run();
    }

    function test_evidenceRejectsAnUnknownScenario() public {
        Evidence e = new Evidence();
        vm.expectRevert(abi.encodeWithSelector(Evidence.UnknownScenario.selector, uint8(5)));
        e.run(5);
    }
}
