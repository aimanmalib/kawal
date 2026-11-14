// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {MainnetConfig} from "../utils/MainnetConfig.sol";

/// @notice Offline checks on config/mainnet.json: the shape every contract script and fork test relies on.
contract MainnetConfigTest is MainnetConfig {
    function setUp() public {
        loadConfig();
    }

    function test_chainIsQieMainnet() public view {
        assertEq(cfgUint(".chainId"), 1990);
        assertEq(cfgString(".hardfork"), "shanghai");
        assertEq(cfgUint(".nativeCurrency.decimals"), 18);
    }

    function test_coreAddressesAreSet() public view {
        assertTrue(cfgAddress(".qiedex.router") != address(0));
        assertTrue(cfgAddress(".qiedex.factory") != address(0));
        assertTrue(token("wqie") != address(0));
        assertTrue(cfgAddress(".lend.comptroller") != address(0));
        assertTrue(cfgAddress(".names.registry") != address(0));
        assertTrue(cfgAddress(".attesters.kawal") != address(0));
    }

    function test_feeFormulaIsSane() public view {
        uint256 num = cfgUint(".qiedex.feeNumerator");
        uint256 den = cfgUint(".qiedex.feeDenominator");
        assertGt(den, 0);
        assertLt(num, den);
    }

    function test_everyStableIsAKnownToken() public view {
        string[] memory ids = vm.parseJsonStringArray(cfg, ".stables");
        assertGt(ids.length, 0);
        for (uint256 i; i < ids.length; ++i) {
            assertTrue(token(ids[i]) != address(0), ids[i]);
        }
    }

    function test_everyLendMarketPointsAtAKnownToken() public view {
        string[] memory ids = vm.parseJsonKeys(cfg, ".lend.markets");
        assertGt(ids.length, 0);
        for (uint256 i; i < ids.length; ++i) {
            string memory base = string.concat(".lend.markets.", ids[i]);
            assertTrue(cfgAddress(string.concat(base, ".market")) != address(0), ids[i]);
            assertTrue(token(cfgString(string.concat(base, ".underlying"))) != address(0), ids[i]);
        }
    }

    function test_everyTokenFeedExists() public view {
        string[] memory ids = vm.parseJsonKeys(cfg, ".oracle.tokenFeeds");
        for (uint256 i; i < ids.length; ++i) {
            string memory feed = cfgString(string.concat(".oracle.tokenFeeds.", ids[i]));
            assertTrue(token(ids[i]) != address(0), ids[i]);
            assertTrue(cfgAddress(string.concat(".oracle.feeds.", feed)) != address(0), feed);
        }
    }
}
