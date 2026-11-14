// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {CommonBase} from "forge-std/Base.sol";
import {IDexRouter} from "../src/interfaces/IKawalRouterDeps.sol";

/// @notice Reads QIE mainnet addresses from config/mainnet.json so scripts and tests never hold their own copy,
///         and holds the deployment plan of PRD 4.3 (fixture tokens, liquidity, wallet funding) in one place.
abstract contract KawalConfig is CommonBase {
    string internal constant CONFIG_PATH = "../config/mainnet.json";

    // Fixture tokens (PRD 4.3 D). Labelled as tests in their names; nobody outside the lists can hold them.
    string internal constant TAX_NAME = "Kawal Fixture Tax (test, do not buy)";
    string internal constant TAX_SYMBOL = "KTAX";
    uint16 internal constant TAX_BPS = 1_500;
    string internal constant TRAP_NAME = "Kawal Fixture Trap (test, do not buy)";
    string internal constant TRAP_SYMBOL = "KTRAP";
    uint256 internal constant FIXTURE_SUPPLY = 1_000_000_000 ether;
    uint256 internal constant FIXTURE_POOL_TOKENS = 100_000_000 ether;
    /// @dev QIE liquidity per fixture pool (PRD 4.3 D: 5 QIE each).
    uint256 internal constant FIXTURE_QIE = 5 ether;

    // Wallet funding from the deployer (PRD 4.17): the attester signs attestations, the demo wallet runs the
    // evidence swaps. Everything else stays with the deployer.
    uint256 internal constant ATTESTER_FUND = 3 ether;
    uint256 internal constant DEMO_FUND = 2 ether;

    // Evidence swaps (PRD 4.3 "Skrip"), also run by the fork tests. The oracle band is wide on purpose: the
    // evidence proves the wiring on real pools, not the spread of the day (fork: pool 5% under the feed).
    uint256 internal constant EVIDENCE_BUY_QIE = 0.5 ether;
    uint256 internal constant EVIDENCE_FIXTURE_QIE = 0.1 ether;
    uint16 internal constant EVIDENCE_SLIPPAGE_BPS = 100;
    uint16 internal constant EVIDENCE_MAX_TAX_BPS = 100;
    uint16 internal constant EVIDENCE_LOW_TAX_BPS = 500;
    uint16 internal constant EVIDENCE_PROBE_BPS = 100;
    uint16 internal constant EVIDENCE_MAX_DEV_BPS = 1_000;
    uint32 internal constant EVIDENCE_MAX_ORACLE_AGE = 1 days;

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

    /// @notice KawalRouter constructor wiring: token → price feed pairs and the USD 1.00 stable list.
    function routerWiring()
        internal
        view
        returns (address[] memory feedTokens, address[] memory feeds, address[] memory stables)
    {
        string[] memory feedIds = vm.parseJsonKeys(cfg, ".oracle.tokenFeeds");
        feedTokens = new address[](feedIds.length);
        feeds = new address[](feedIds.length);
        for (uint256 i; i < feedIds.length; ++i) {
            feedTokens[i] = token(feedIds[i]);
            string memory symbol = cfgString(string.concat(".oracle.tokenFeeds.", feedIds[i]));
            feeds[i] = cfgAddress(string.concat(".oracle.feeds.", symbol));
        }
        string[] memory stableIds = vm.parseJsonStringArray(cfg, ".stables");
        stables = new address[](stableIds.length);
        for (uint256 i; i < stableIds.length; ++i) {
            stables[i] = token(stableIds[i]);
        }
    }

    function _path(address a, address b) internal pure returns (address[] memory p) {
        p = new address[](2);
        (p[0], p[1]) = (a, b);
    }

    /// @dev QIEDEX quote for the last hop of `path`.
    function _quote(uint256 amount, address[] memory path) internal view returns (uint256) {
        uint256[] memory outs = IDexRouter(cfgAddress(".qiedex.router")).getAmountsOut(amount, path);
        return outs[outs.length - 1];
    }
}
