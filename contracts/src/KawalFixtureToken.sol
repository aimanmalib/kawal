// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IDexFactory} from "./interfaces/IKawalRouterDeps.sol";

/// @title KawalFixtureToken
/// @notice A TEST token for repeatable Kawal demos. Do not buy it. Two deployments exist on QIE mainnet:
///         "Kawal Fixture Tax (test, do not buy)" takes a 15% transfer tax; "Kawal Fixture Trap (test, do not buy)"
///         refuses every transfer into its pool except from the `canSell` list.
/// @dev Both lists are written once in the constructor and never change. There is no owner, no mint after the
///      constructor, no admin function and no way to change the tax. Rules, checked on every transfer:
///      - into the pool (`PAIR`): the sender must be on `canSell`, otherwise `SellBlocked`;
///      - to anyone else: the receiver must be on `canReceiveFromPair`, otherwise `ReceiveBlocked`, so an outsider
///        can neither buy from the pool nor be handed tokens by a holder;
///      - when `TAX_BPS` > 0 and neither side is `DEPLOYER`, `TAX_BPS` of the amount is burned.
///      `DEPLOYER` is on both lists, so it can add and remove liquidity.
contract KawalFixtureToken is ERC20 {
    uint16 public constant BPS = 10_000;
    /// @notice Highest tax the constructor accepts.
    uint16 public constant MAX_TAX_BPS = 5_000;

    /// @notice Transfer tax in basis points, burned. 0 for the trap deployment.
    uint16 public immutable TAX_BPS;
    /// @notice Address that deployed the token: holds the supply, exempt from tax, on both lists.
    address public immutable DEPLOYER;
    /// @notice The token/WQIE pool on the DEX factory, created (or found) in the constructor.
    address public immutable PAIR;

    /// @notice Addresses allowed to receive the token (from the pool or from any holder).
    mapping(address account => bool) public canReceiveFromPair;
    /// @notice Addresses allowed to send the token into the pool.
    mapping(address account => bool) public canSell;

    error SellBlocked(address from);
    error ReceiveBlocked(address to);
    error BadTax(uint16 taxBps);
    error ZeroAddress();

    constructor(
        string memory name_,
        string memory symbol_,
        uint16 taxBps,
        uint256 supply,
        address factory,
        address wqie,
        address[] memory receivers,
        address[] memory sellers
    ) ERC20(name_, symbol_) {
        if (taxBps > MAX_TAX_BPS) revert BadTax(taxBps);
        if (factory == address(0) || wqie == address(0)) revert ZeroAddress();
        TAX_BPS = taxBps;
        DEPLOYER = msg.sender;

        address pair = IDexFactory(factory).getPair(address(this), wqie);
        if (pair == address(0)) pair = IDexFactory(factory).createPair(address(this), wqie);
        PAIR = pair;

        canReceiveFromPair[msg.sender] = true;
        canSell[msg.sender] = true;
        for (uint256 i; i < receivers.length; ++i) {
            if (receivers[i] == address(0)) revert ZeroAddress();
            canReceiveFromPair[receivers[i]] = true;
        }
        for (uint256 i; i < sellers.length; ++i) {
            if (sellers[i] == address(0)) revert ZeroAddress();
            canSell[sellers[i]] = true;
        }
        _mint(msg.sender, supply);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from == address(0) || to == address(0)) {
            // Mint (constructor only) and the tax burn below.
            super._update(from, to, value);
            return;
        }
        if (to == PAIR) {
            if (!canSell[from]) revert SellBlocked(from);
        } else if (!canReceiveFromPair[to]) {
            revert ReceiveBlocked(to);
        }
        if (TAX_BPS != 0 && from != DEPLOYER && to != DEPLOYER) {
            uint256 tax = (value * TAX_BPS) / BPS;
            super._update(from, address(0), tax);
            value -= tax;
        }
        super._update(from, to, value);
    }
}
