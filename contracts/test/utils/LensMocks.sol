// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice A well-behaved token with an allowance set by the test.
contract PlainToken is ERC20 {
    constructor(string memory n, string memory s) ERC20(n, s) {
        _mint(msg.sender, 1_000e18);
    }
}

/// @notice Returns whatever bytes the test sets, for every call (name, symbol, decimals, reserves...).
contract RawReturner {
    bytes public payload;
    bool public fails;

    function set(bytes memory p, bool f) external {
        payload = p;
        fails = f;
    }

    fallback() external {
        bytes memory p = payload;
        bool f = fails;
        assembly {
            if f { revert(add(p, 0x20), mload(p)) }
            return(add(p, 0x20), mload(p))
        }
    }
}

/// @notice Token with bytes32 metadata, as some early tokens have.
contract Bytes32Token {
    function name() external pure returns (bytes32) {
        return "Old Token";
    }

    function symbol() external pure returns (bytes32) {
        return "OLD";
    }

    function decimals() external pure returns (uint8) {
        return 9;
    }

    function totalSupply() external pure returns (uint256) {
        return 42;
    }
}

/// @notice Burns all gas it is given on every call.
contract GasBurner {
    fallback() external {
        while (true) {}
    }
}

/// @notice Returns a 64 KiB blob on every call.
contract ReturnBomb {
    fallback() external {
        assembly {
            return(0, 65536)
        }
    }
}

contract MockPair {
    address public token0;
    address public token1;
    uint112 private r0;
    uint112 private r1;

    constructor(address a, address b, uint112 x, uint112 y) {
        (token0, token1, r0, r1) = (a, b, x, y);
    }

    function getReserves() external view returns (uint112, uint112, uint32) {
        return (r0, r1, 1_700_000_000);
    }
}

/// @notice A pair whose getReserves() returns three raw words, so a test can report values too wide for the V2 types.
contract RawReservesPair {
    address public constant token0 = address(1);
    address public constant token1 = address(2);
    uint256 private r0;
    uint256 private r1;
    uint256 private ts;

    function set(uint256 a, uint256 b, uint256 c) external {
        (r0, r1, ts) = (a, b, c);
    }

    function getReserves() external view returns (uint256, uint256, uint256) {
        return (r0, r1, ts);
    }
}

contract MockFactory {
    address[] public allPairs;

    function add(address pair) external {
        allPairs.push(pair);
    }

    function allPairsLength() external view returns (uint256) {
        return allPairs.length;
    }
}

contract MockFeed {
    int256 public answer;
    uint256 public updatedAt;
    uint256 public dec;

    constructor(int256 a, uint256 u, uint256 d) {
        (answer, updatedAt, dec) = (a, u, d);
    }

    function decimals() external view returns (uint256) {
        return dec;
    }

    function setAnswer(int256 a) external {
        answer = a;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (7, answer, updatedAt, updatedAt, 7);
    }
}
