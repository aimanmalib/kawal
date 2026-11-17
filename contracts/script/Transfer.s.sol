// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";

/// @notice One plain QIE transfer from the deployer (PRD 4.17: the one-off amount for the team's submission wallet).
/// @dev KAWAL_DEPLOYER_KEY comes from the environment at run time, so the key never appears on a command line.
contract Transfer is Script {
    error WrongChain(uint256 chainId);

    function run(address payable to, uint256 amount) external {
        if (block.chainid != 1990) revert WrongChain(block.chainid);
        vm.startBroadcast(vm.envUint("KAWAL_DEPLOYER_KEY"));
        to.transfer(amount);
        vm.stopBroadcast();
    }
}
