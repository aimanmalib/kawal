// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IDexRouter} from "../src/interfaces/IKawalRouterDeps.sol";

/// @notice The QIEDEX router functions the scripts use on top of the swap set KawalRouter needs.
/// Written for this repo from the public function signatures.
interface IQiedexRouter is IDexRouter {
    function addLiquidityETH(
        address token,
        uint256 amountTokenDesired,
        uint256 amountTokenMin,
        uint256 amountETHMin,
        address to,
        uint256 deadline
    ) external payable returns (uint256 amountToken, uint256 amountETH, uint256 liquidity);
}
