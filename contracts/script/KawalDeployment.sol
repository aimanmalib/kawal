// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {KawalRouter} from "../src/KawalRouter.sol";
import {KawalFixtureToken} from "../src/KawalFixtureToken.sol";
import {IQiedexRouter} from "./IQiedexRouter.sol";
import {KawalConfig} from "./KawalConfig.sol";

/// @notice Deployment steps shared by script/Deploy.s.sol and the fork tests, so both build the same thing.
///         The caller (the broadcasting deployer, or the test contract) becomes the fixture token `DEPLOYER`.
abstract contract KawalDeployment is KawalConfig {
    /// @dev Seconds a liquidity transaction may wait in the mempool.
    uint256 internal constant TX_WINDOW = 600;

    function _deployRouter() internal returns (KawalRouter) {
        (address[] memory feedTokens, address[] memory feeds, address[] memory stables) = routerWiring();
        return new KawalRouter(
            cfgAddress(".qiedex.router"), cfgAddress(".qiedex.factory"), token("wqie"), feedTokens, feeds, stables
        );
    }

    /// @dev Deploys one fixture token (PRD 4.3 D). Only KawalRouter and the demo wallet may receive it; only the
    ///      deployer may sell it, so the router's trial sell fails by design.
    function _deployFixture(string memory name, string memory symbol, uint16 taxBps, address router, address demo)
        internal
        returns (KawalFixtureToken t)
    {
        address[] memory receivers = new address[](2);
        (receivers[0], receivers[1]) = (router, demo);
        t = new KawalFixtureToken(
            name,
            symbol,
            taxBps,
            FIXTURE_SUPPLY,
            cfgAddress(".qiedex.factory"),
            token("wqie"),
            receivers,
            new address[](0)
        );
    }

    /// @dev Seeds the fixture pool with FIXTURE_QIE and FIXTURE_POOL_TOKENS. The pool is new, so both amounts are
    ///      taken in full; the LP tokens stay with the deployer, who alone can remove the liquidity later.
    function _seedPool(KawalFixtureToken t, address lpTo) internal {
        IQiedexRouter qiedex = IQiedexRouter(cfgAddress(".qiedex.router"));
        t.approve(address(qiedex), FIXTURE_POOL_TOKENS);
        qiedex.addLiquidityETH{value: FIXTURE_QIE}(
            address(t), FIXTURE_POOL_TOKENS, FIXTURE_POOL_TOKENS, FIXTURE_QIE, lpTo, block.timestamp + TX_WINDOW
        );
    }
}
