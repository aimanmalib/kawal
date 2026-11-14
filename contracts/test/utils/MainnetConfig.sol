// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";

/// @notice Reads QIE mainnet addresses from config/mainnet.json so tests never hold their own copy.
abstract contract MainnetConfig is Test {
    string internal constant CONFIG_PATH = "../config/mainnet.json";

    string internal cfg;

    function loadConfig() internal {
        cfg = vm.readFile(CONFIG_PATH);
    }

    function cfgAddress(string memory key) internal view returns (address) {
        return vm.parseJsonAddress(cfg, key);
    }

    function cfgUint(string memory key) internal view returns (uint256) {
        return vm.parseJsonUint(cfg, key);
    }

    function cfgString(string memory key) internal view returns (string memory) {
        return vm.parseJsonString(cfg, key);
    }

    function token(string memory id) internal view returns (address) {
        return cfgAddress(string.concat(".tokens.", id, ".address"));
    }

    function tokenDecimals(string memory id) internal view returns (uint256) {
        return cfgUint(string.concat(".tokens.", id, ".decimals"));
    }

    /// @dev RPC for fork suites: QIE_RPC_URL when set, otherwise the first endpoint in the config.
    function rpcUrl() internal view returns (string memory) {
        return vm.envOr("QIE_RPC_URL", cfgString(".rpc[0]"));
    }
}
