// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {KawalFixtureToken} from "../../src/KawalFixtureToken.sol";
import {MockDexPair} from "./DexMocks.sol";
import {RouterFixture} from "./RouterFixture.sol";

/// @dev Deploys the two fixture tokens as PRD 4.3 D describes, on the mock DEX of RouterFixture:
///      receivers = KawalRouter + demo wallet (+ deployer, always), sellers = deployer only.
abstract contract FixtureTokens is RouterFixture {
    KawalFixtureToken internal fxTax;
    KawalFixtureToken internal fxTrap;

    address internal constant DEMO = address(0xDE30);
    uint16 internal constant FIXTURE_TAX_BPS = 1500;
    uint256 internal constant FIXTURE_SUPPLY = 1_000_000_000e18;

    function _deployFixtures() internal {
        address[] memory receivers = new address[](2);
        (receivers[0], receivers[1]) = (address(kr), DEMO);
        address[] memory sellers = new address[](0);
        fxTax = new KawalFixtureToken(
            "Kawal Fixture Tax (test, do not buy)",
            "KTAX",
            FIXTURE_TAX_BPS,
            FIXTURE_SUPPLY,
            address(factory),
            address(wqie),
            receivers,
            sellers
        );
        fxTrap = new KawalFixtureToken(
            "Kawal Fixture Trap (test, do not buy)",
            "KTRAP",
            0,
            FIXTURE_SUPPLY,
            address(factory),
            address(wqie),
            receivers,
            sellers
        );
        _seed(fxTax, 10_000e18, 1_000_000e18);
        _seed(fxTrap, 10_000e18, 1_000_000e18);
    }

    /// @dev The deployer (this test) adds liquidity the way it would on mainnet: both sides into the pool, then sync.
    function _seed(KawalFixtureToken t, uint256 qie, uint256 tokens) internal {
        _fund(address(wqie), t.PAIR(), qie);
        t.transfer(t.PAIR(), tokens);
        MockDexPair(t.PAIR()).sync();
    }
}
