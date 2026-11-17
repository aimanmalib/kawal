// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {KawalAttest} from "../src/KawalAttest.sol";

/// @notice Publishes token verdicts measured at one block to KawalAttest from the attester wallet
///         (scripts/attest-tokens.sh builds the lists from the live token reports).
/// @dev KAWAL_ATTESTER_KEY comes from the environment at run time, so the key never appears on a command line.
contract Attest is Script {
    error WrongChain(uint256 chainId);

    function run(
        KawalAttest attest,
        address[] calldata subjects,
        uint8[] calldata verdicts,
        bytes32[] calldata hashes,
        uint64 atBlock
    ) external {
        if (block.chainid != 1990) revert WrongChain(block.chainid);
        vm.startBroadcast(vm.envUint("KAWAL_ATTESTER_KEY"));
        attest.attestBatch(subjects, verdicts, hashes, atBlock);
        vm.stopBroadcast();
    }
}
