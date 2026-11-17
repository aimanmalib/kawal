// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Deploy} from "../../script/Deploy.s.sol";
import {Evidence} from "../../script/Evidence.s.sol";
import {Attest} from "../../script/Attest.s.sol";
import {Swap} from "../../script/Swap.s.sol";
import {KawalRouter} from "../../src/KawalRouter.sol";
import {KawalAttest} from "../../src/KawalAttest.sol";

/// @notice Offline checks of the mainnet scripts' own guards. The full runs are rehearsed on a fork by
///         scripts/contracts-dry-run.sh (needs network).
contract ScriptsTest is Test {
    uint256 internal constant MAINNET = 1990;

    function setUp() public {
        (, uint256 deployerKey) = makeAddrAndKey("deployer");
        (, uint256 demoKey) = makeAddrAndKey("demo");
        (, uint256 attesterKey) = makeAddrAndKey("attester");
        vm.setEnv("KAWAL_DEPLOYER_KEY", vm.toString(bytes32(deployerKey)));
        vm.setEnv("KAWAL_DEMO_KEY", vm.toString(bytes32(demoKey)));
        vm.setEnv("KAWAL_ATTESTER_KEY", vm.toString(bytes32(attesterKey)));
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

    function _batch() internal returns (address[] memory s, uint8[] memory v, bytes32[] memory h) {
        s = new address[](2);
        v = new uint8[](2);
        h = new bytes32[](2);
        (s[0], s[1]) = (makeAddr("tokenA"), makeAddr("tokenB"));
        (v[0], v[1]) = (1, 3);
        (h[0], h[1]) = (keccak256("report A"), keccak256("report B"));
    }

    function test_attestRefusesAnotherChain() public {
        Attest a = new Attest();
        (address[] memory s, uint8[] memory v, bytes32[] memory h) = _batch();
        vm.expectRevert(abi.encodeWithSelector(Attest.WrongChain.selector, block.chainid));
        a.run(new KawalAttest(), s, v, h, 1);
    }

    function test_attestRecordsTheBatchAsTheAttester() public {
        vm.chainId(MAINNET);
        vm.roll(100);
        KawalAttest attest = new KawalAttest();
        (address[] memory s, uint8[] memory v, bytes32[] memory h) = _batch();
        new Attest().run(attest, s, v, h, 99);
        KawalAttest.Attestation memory got = attest.latest(makeAddr("attester"), s[1]);
        assertEq(got.verdict, 3);
        assertEq(got.reportHash, h[1]);
        assertEq(got.atBlock, 99);
        assertEq(attest.latest(makeAddr("attester"), s[0]).verdict, 1);
    }

    function _quotedBuy() internal returns (bytes memory) {
        address[] memory path = new address[](2);
        path[0] = makeAddr("wqie");
        path[1] = makeAddr("qusdc");
        return abi.encodeCall(
            KawalRouter.buy, (path, KawalRouter.Guard(6069, 100, 300, 0, 86_400), makeAddr("demo"), 1_794_921_359)
        );
    }

    function test_swapRefusesAnotherChain() public {
        Swap sw = new Swap();
        bytes memory data = _quotedBuy();
        vm.expectRevert(abi.encodeWithSelector(Swap.WrongChain.selector, block.chainid));
        sw.run(makeAddr("router"), data, 0.04 ether, 800_000, 0);
    }

    function test_swapRefusesACallThatIsNotABuy() public {
        vm.chainId(MAINNET);
        Swap sw = new Swap();
        vm.expectRevert(Swap.NotABuy.selector);
        sw.run(makeAddr("router"), abi.encodeWithSignature("transfer(address,uint256)", makeAddr("x"), 1), 0, 800_000, 0);
    }

    function test_swapRefusesAQuoteForAnotherWallet() public {
        vm.chainId(MAINNET);
        Swap sw = new Swap();
        vm.setEnv("KAWAL_DEMO_KEY", vm.toString(bytes32(uint256(7))));
        bytes memory data = _quotedBuy();
        vm.expectRevert(abi.encodeWithSelector(Swap.WrongRecipient.selector, makeAddr("demo"), vm.addr(7)));
        sw.run(makeAddr("router"), data, 0.04 ether, 800_000, 0);
    }

    function test_swapTrialSaleChangesOnlyTheProbeAndTheFloor() public {
        Swap sw = new Swap();
        bytes memory data = _quotedBuy();
        address[] memory path = new address[](2);
        path[0] = makeAddr("wqie");
        path[1] = makeAddr("qusdc");
        // 6069 × 99% = 6008.31, rounded down.
        bytes memory want = abi.encodeCall(
            KawalRouter.buy,
            (path, KawalRouter.Guard(6008, 100, 300, 100, 86_400), makeAddr("demo"), 1_794_921_359)
        );
        assertEq(sw.withTrialSale(data, 100), want);
    }
}
