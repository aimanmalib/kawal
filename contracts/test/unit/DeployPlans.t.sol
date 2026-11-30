// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {DeployPlans} from "../../script/DeployPlans.s.sol";
import {KawalPlans} from "../../src/KawalPlans.sol";

/// @notice Offline checks of script/DeployPlans.s.sol: its chain guard, the prices it builds from config/pricing.json,
///         and (once config/mainnet.json names the plans treasury) the whole deployment, rehearsed without a network.
contract DeployPlansTest is Test {
    uint256 internal constant MAINNET = 1990;
    uint256 internal constant QUSDC_UNIT = 1e6;

    DeployPlans internal script;

    function setUp() public {
        (, uint256 deployerKey) = makeAddrAndKey("deployer");
        vm.setEnv("KAWAL_DEPLOYER_KEY", vm.toString(bytes32(deployerKey)));
        script = new DeployPlans();
    }

    function test_refusesAnotherChain() public {
        vm.expectRevert(abi.encodeWithSelector(DeployPlans.WrongChain.selector, block.chainid));
        script.run();
    }

    function test_pricesFollowThePlansInFileOrder() public view {
        string memory pricing = string.concat(
            '{"currency":"QUSDC","period":"month","plans":',
            '[{"id":"free","price":0},{"id":"a","price":7},{"id":"b","price":1000}]}'
        );
        uint256[] memory p = script.planPrices(pricing, 6);
        assertEq(p.length, 3);
        assertEq(p[0], 0);
        assertEq(p[1], 7_000_000);
        assertEq(p[2], 1_000_000_000);
    }

    /// The real file: the free plan first at 0, then paid plans, each its whole-QUSDC price in 6-decimal units.
    function test_pricingFileGivesTheFreePlanFirst() public view {
        string memory pricing = vm.readFile("../config/pricing.json");
        uint256[] memory p = script.planPrices(pricing, 6);
        assertGt(p.length, 1, "no paid plan");
        assertEq(p[0], 0, "plan 0 is not the free plan");
        for (uint256 i = 1; i < p.length; ++i) {
            uint256 whole = vm.parseJsonUint(pricing, string.concat(".plans[", vm.toString(i), "].price"));
            assertGt(whole, 0);
            assertEq(p[i], whole * QUSDC_UNIT);
        }
    }

    function test_refusesPricingInAnotherCurrencyOrPeriod() public {
        vm.expectRevert(abi.encodeWithSelector(DeployPlans.UnexpectedPricing.selector, ".currency", "QIE"));
        script.planPrices('{"currency":"QIE","period":"month","plans":[]}', 6);
        vm.expectRevert(abi.encodeWithSelector(DeployPlans.UnexpectedPricing.selector, ".period", "year"));
        script.planPrices('{"currency":"QUSDC","period":"year","plans":[]}', 6);
    }

    /// The deployment that is later broadcast, run offline (the constructor calls nothing). Skipped until
    /// config/mainnet.json holds an address at `.kawal.plansTreasury`.
    function test_runDeploysFromTheConfig() public {
        string memory cfg = vm.readFile("../config/mainnet.json");
        address treasury;
        try vm.parseJsonAddress(cfg, ".kawal.plansTreasury") returns (address a) {
            treasury = a;
        } catch {}
        vm.skip(treasury == address(0));

        vm.chainId(MAINNET);
        KawalPlans plans = script.run();
        assertEq(address(plans.TOKEN()), vm.parseJsonAddress(cfg, ".tokens.qusdc.address"));
        assertEq(plans.TREASURY(), treasury);
        assertEq(plans.PERIOD(), 30 days);
        uint256[] memory p = script.planPrices(vm.readFile("../config/pricing.json"), 6);
        assertEq(plans.planCount(), p.length);
        for (uint256 i; i < p.length; ++i) {
            assertEq(plans.price(i), p[i]);
        }
    }
}
