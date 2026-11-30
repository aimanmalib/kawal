// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Usage, from contracts/, with KAWAL_DEPLOYER_KEY set in the environment (never on the command line):
//   forge script script/DeployPlans.s.sol:DeployPlans --rpc-url <QIE RPC>               simulates, sends nothing
//   forge script script/DeployPlans.s.sol:DeployPlans --rpc-url <QIE RPC> --broadcast   deploys on QIE mainnet
// Reads config/mainnet.json (.tokens.qusdc, .kawal.plansTreasury) and config/pricing.json (.plans in file order).
// Prints KAWAL_PLANS=<address> and each plan's price in QUSDC units.

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {KawalPlans} from "../src/KawalPlans.sol";
import {KawalConfig} from "./KawalConfig.sol";

/// @notice Deploys KawalPlans on QIE mainnet: Kawal's paid plans, paid in QUSDC straight to the plans treasury in
///         30-day periods, one plan per entry of config/pricing.json (the free plan first, at price 0).
/// @dev The key is read from the environment at run time and never written anywhere. Without `--broadcast`, forge only
///      simulates the deployment; nothing in this script sends a transaction by itself.
contract DeployPlans is Script, KawalConfig {
    string internal constant PRICING_PATH = "../config/pricing.json";
    /// @dev config/pricing.json quotes monthly prices; one paid period is 30 days.
    uint64 internal constant PLAN_PERIOD = 30 days;

    error WrongChain(uint256 chainId);
    /// @dev config/pricing.json no longer says what this script assumes (QUSDC, per month).
    error UnexpectedPricing(string key, string value);

    function run() external returns (KawalPlans plans) {
        loadConfig();
        if (block.chainid != cfgUint(".chainId")) revert WrongChain(block.chainid);
        string memory pricing = vm.readFile(PRICING_PATH);
        uint256[] memory prices = planPrices(pricing, tokenDecimals("qusdc"));
        address treasury = cfgAddress(".kawal.plansTreasury");

        vm.startBroadcast(vm.envUint("KAWAL_DEPLOYER_KEY"));
        plans = new KawalPlans(IERC20(token("qusdc")), treasury, PLAN_PERIOD, prices);
        vm.stopBroadcast();

        console2.log(string.concat("KAWAL_PLANS=", vm.toString(address(plans))));
        for (uint256 i; i < prices.length; ++i) {
            string memory id = vm.parseJsonString(pricing, _plan(i, ".id"));
            console2.log(string.concat("plan ", vm.toString(i), " ", id, ": ", vm.toString(prices[i]), " per period"));
        }
    }

    /// @notice KawalPlans prices from config/pricing.json: one per entry of `.plans`, in file order, as the whole-QUSDC
    ///         price times 10^`decimals` (25 → 25_000_000 with QUSDC's 6 decimals).
    function planPrices(string memory pricing, uint256 decimals) public view returns (uint256[] memory prices) {
        _expect(pricing, ".currency", "QUSDC");
        _expect(pricing, ".period", "month");
        uint256 n;
        while (vm.keyExistsJson(pricing, _plan(n, ""))) ++n;
        prices = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            prices[i] = vm.parseJsonUint(pricing, _plan(i, ".price")) * 10 ** decimals;
        }
    }

    function _expect(string memory pricing, string memory key, string memory want) private pure {
        string memory got = vm.parseJsonString(pricing, key);
        if (keccak256(bytes(got)) != keccak256(bytes(want))) revert UnexpectedPricing(key, got);
    }

    function _plan(uint256 i, string memory field) private pure returns (string memory) {
        return string.concat(".plans[", vm.toString(i), "]", field);
    }
}
