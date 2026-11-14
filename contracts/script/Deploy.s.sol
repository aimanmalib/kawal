// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {KawalLens} from "../src/KawalLens.sol";
import {KawalAttest} from "../src/KawalAttest.sol";
import {KawalRouter} from "../src/KawalRouter.sol";
import {KawalFixtureToken} from "../src/KawalFixtureToken.sol";
import {KawalDeployment} from "./KawalDeployment.sol";

/// @notice Deploys Kawal on QIE mainnet in the order of PRD 4.3: Lens, Attest, Router, the two fixture tokens,
///         their liquidity, then funds the attester and demo wallets (PRD 4.17).
/// @dev Keys come from the environment at run time and are never written anywhere:
///      KAWAL_DEPLOYER_KEY (private key), KAWAL_ATTESTER_ADDRESS and KAWAL_DEMO_ADDRESS (public addresses).
///      Prints `KAWAL_<NAME>=<address>` lines that scripts/deploy-contracts.sh reads.
contract Deploy is Script, KawalDeployment {
    struct Deployed {
        KawalLens lens;
        KawalAttest attest;
        KawalRouter router;
        KawalFixtureToken tax;
        KawalFixtureToken trap;
    }

    error WrongChain(uint256 chainId);
    error ShortBalance(uint256 have, uint256 need);

    function run() external returns (Deployed memory d) {
        loadConfig();
        if (block.chainid != cfgUint(".chainId")) revert WrongChain(block.chainid);
        uint256 key = vm.envUint("KAWAL_DEPLOYER_KEY");
        address deployer = vm.addr(key);
        address attester = vm.envAddress("KAWAL_ATTESTER_ADDRESS");
        address demo = vm.envAddress("KAWAL_DEMO_ADDRESS");

        uint256 need = 2 * FIXTURE_QIE + ATTESTER_FUND + DEMO_FUND;
        if (deployer.balance < need) revert ShortBalance(deployer.balance, need);

        vm.startBroadcast(key);
        d.lens = new KawalLens();
        d.attest = new KawalAttest();
        d.router = _deployRouter();
        d.tax = _deployFixture(TAX_NAME, TAX_SYMBOL, TAX_BPS, address(d.router), demo);
        d.trap = _deployFixture(TRAP_NAME, TRAP_SYMBOL, 0, address(d.router), demo);
        _seedPool(d.tax, deployer);
        _seedPool(d.trap, deployer);
        payable(attester).transfer(ATTESTER_FUND);
        payable(demo).transfer(DEMO_FUND);
        vm.stopBroadcast();

        console2.log(string.concat("KAWAL_LENS=", vm.toString(address(d.lens))));
        console2.log(string.concat("KAWAL_ATTEST=", vm.toString(address(d.attest))));
        console2.log(string.concat("KAWAL_ROUTER=", vm.toString(address(d.router))));
        console2.log(string.concat("KAWAL_TAX=", vm.toString(address(d.tax))));
        console2.log(string.concat("KAWAL_TRAP=", vm.toString(address(d.trap))));
    }
}
