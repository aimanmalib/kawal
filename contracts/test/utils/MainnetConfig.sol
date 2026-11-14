// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {KawalConfig} from "../../script/KawalConfig.sol";

/// @notice Tests read the same config and deployment plan as the scripts.
abstract contract MainnetConfig is Test, KawalConfig {}
