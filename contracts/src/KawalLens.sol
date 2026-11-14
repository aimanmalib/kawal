// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title KawalLens
/// @notice Stateless batched reads for the Kawal API and SDK: token facts, allowances, DEX pairs, price feeds,
///         and a generic static multicall. Holds no state and no funds; every function is `view`.
/// @dev Reads of third-party contracts go through `_read`, which caps gas and copied return data, so one token
///      that reverts, burns gas or returns a huge or malformed blob only marks its own entry as failed.
contract KawalLens {
    /// @notice Gas forwarded to each third-party read (name, symbol, reserves, feed, ...).
    uint256 public constant READ_GAS = 100_000;
    /// @notice Bytes of return data copied from each third-party read; enough for a 448-byte string.
    uint256 public constant MAX_RETURN = 512;

    struct TokenInfo {
        address token;
        bool hasCode;
        bool nameOk;
        bool symbolOk;
        bool decimalsOk;
        bool supplyOk;
        string name;
        string symbol;
        uint8 decimals;
        uint256 totalSupply;
    }

    struct AllowanceInfo {
        bool ok;
        uint256 amount;
    }

    struct PairInfo {
        address pair;
        bool ok;
        address token0;
        address token1;
        uint112 reserve0;
        uint112 reserve1;
        uint32 blockTimestampLast;
    }

    struct FeedInfo {
        bool ok;
        int256 answer;
        uint8 decimals;
        uint256 updatedAt;
    }

    struct Call {
        address target;
        bool allowFailure;
        bytes callData;
    }

    struct Result {
        bool success;
        bytes returnData;
    }

    error LengthMismatch();
    error CallFailed(uint256 index);

    /// @notice name, symbol, decimals and total supply of each token. Accepts string or bytes32 metadata.
    function tokens(address[] calldata list) external view returns (TokenInfo[] memory out) {
        out = new TokenInfo[](list.length);
        for (uint256 i; i < list.length; ++i) {
            out[i] = _token(list[i]);
        }
    }

    /// @notice allowance(owner, spenders[i]) on tokens[i], element by element.
    function allowances(address owner, address[] calldata tokenList, address[] calldata spenders)
        external
        view
        returns (AllowanceInfo[] memory out)
    {
        if (tokenList.length != spenders.length) revert LengthMismatch();
        out = new AllowanceInfo[](tokenList.length);
        for (uint256 i; i < tokenList.length; ++i) {
            (bool ok, bytes memory ret) = _read(tokenList[i], abi.encodeWithSelector(0xdd62ed3e, owner, spenders[i]));
            (out[i].ok, out[i].amount) = _word(ok, ret, 0);
        }
    }

    /// @notice Pairs `start` .. `start + count - 1` of a Uniswap V2 style factory (clamped to its length).
    /// @return total allPairsLength() of the factory.
    function pairs(address factory, uint256 start, uint256 count)
        external
        view
        returns (uint256 total, PairInfo[] memory out)
    {
        total = IV2Factory(factory).allPairsLength();
        uint256 n = start >= total ? 0 : total - start;
        if (count < n) n = count;
        out = new PairInfo[](n);
        for (uint256 i; i < n; ++i) {
            address pair = IV2Factory(factory).allPairs(start + i);
            out[i] = _pair(pair);
        }
    }

    /// @notice latestRoundData() and decimals() of each Chainlink-style feed.
    function feeds(address[] calldata list) external view returns (FeedInfo[] memory out) {
        out = new FeedInfo[](list.length);
        for (uint256 i; i < list.length; ++i) {
            (bool ok, bytes memory ret) = _read(list[i], abi.encodeWithSelector(0xfeaf968c));
            if (!ok || ret.length < 160) continue;
            (, int256 answer,, uint256 updatedAt,) = abi.decode(ret, (uint256, int256, uint256, uint256, uint256));
            (bool dOk, uint256 dec) = _word(true, _readOnly(list[i], 0x313ce567), 0);
            if (!dOk || dec > type(uint8).max) continue;
            // forge-lint: disable-next-line(unsafe-typecast) range checked above
            out[i] = FeedInfo({ok: true, answer: answer, decimals: uint8(dec), updatedAt: updatedAt});
        }
    }

    /// @notice Static calls in one request. A failed call reverts the whole batch unless `allowFailure` is set.
    function aggregate(Call[] calldata calls) external view returns (Result[] memory out) {
        out = new Result[](calls.length);
        for (uint256 i; i < calls.length; ++i) {
            (bool success, bytes memory ret) = calls[i].target.staticcall(calls[i].callData);
            if (!success && !calls[i].allowFailure) revert CallFailed(i);
            out[i] = Result({success: success, returnData: ret});
        }
    }

    function _token(address t) private view returns (TokenInfo memory info) {
        info.token = t;
        info.hasCode = t.code.length != 0;
        if (!info.hasCode) return info;
        (info.nameOk, info.name) = _text(_readOnly(t, 0x06fdde03));
        (info.symbolOk, info.symbol) = _text(_readOnly(t, 0x95d89b41));
        (bool dOk, uint256 dec) = _word(true, _readOnly(t, 0x313ce567), 0);
        // forge-lint: disable-next-line(unsafe-typecast) range checked in the same line
        if (dOk && dec <= type(uint8).max) (info.decimalsOk, info.decimals) = (true, uint8(dec));
        (info.supplyOk, info.totalSupply) = _word(true, _readOnly(t, 0x18160ddd), 0);
    }

    function _pair(address pair) private view returns (PairInfo memory info) {
        info.pair = pair;
        (bool ok0, uint256 t0) = _word(true, _readOnly(pair, 0x0dfe1681), 0);
        (bool ok1, uint256 t1) = _word(true, _readOnly(pair, 0xd21220a7), 0);
        (bool okR, bytes memory r) = _read(pair, abi.encodeWithSelector(0x0902f1ac));
        if (!ok0 || !ok1 || !okR || r.length < 96 || t0 > type(uint160).max || t1 > type(uint160).max) return info;
        (uint256 r0, uint256 r1, uint256 ts) = abi.decode(r, (uint256, uint256, uint256));
        if (r0 > type(uint112).max || r1 > type(uint112).max || ts > type(uint32).max) return info;
        info.ok = true;
        // forge-lint: disable-start(unsafe-typecast) every value range checked above
        info.token0 = address(uint160(t0));
        info.token1 = address(uint160(t1));
        info.reserve0 = uint112(r0);
        info.reserve1 = uint112(r1);
        info.blockTimestampLast = uint32(ts);
        // forge-lint: disable-end(unsafe-typecast)
    }

    /// @dev Return data of a successful zero-argument read, or empty bytes when the call failed.
    function _readOnly(address target, bytes4 selector) private view returns (bytes memory ret) {
        bool ok;
        (ok, ret) = _read(target, abi.encodeWithSelector(selector));
        if (!ok) ret = "";
    }

    /// @dev staticcall with at most READ_GAS gas, copying at most MAX_RETURN bytes. No code = failure.
    function _read(address target, bytes memory data) private view returns (bool ok, bytes memory ret) {
        if (target.code.length == 0) return (false, ret);
        uint256 gasCap = READ_GAS;
        uint256 maxReturn = MAX_RETURN;
        assembly ("memory-safe") {
            ok := staticcall(gasCap, target, add(data, 0x20), mload(data), 0, 0)
            let size := returndatasize()
            if gt(size, maxReturn) { size := maxReturn }
            ret := mload(0x40)
            mstore(ret, size)
            returndatacopy(add(ret, 0x20), 0, size)
            mstore(0x40, add(add(ret, 0x20), and(add(size, 31), not(31))))
        }
    }

    /// @dev Word `index` of `ret`, when the call succeeded and returned enough bytes.
    function _word(bool ok, bytes memory ret, uint256 index) private pure returns (bool, uint256 value) {
        if (!ok || ret.length < (index + 1) * 32) return (false, 0);
        assembly ("memory-safe") {
            value := mload(add(add(ret, 0x20), mul(index, 0x20)))
        }
        return (true, value);
    }

    /// @dev Decodes an ABI string or a bytes32 (trailing zeros trimmed). Malformed data = (false, "").
    function _text(bytes memory ret) internal pure returns (bool, string memory) {
        if (ret.length == 32) {
            bytes32 word;
            assembly ("memory-safe") {
                word := mload(add(ret, 0x20))
            }
            uint256 len = 0;
            while (len < 32 && word[len] != 0) ++len;
            bytes memory s = new bytes(len);
            for (uint256 i; i < len; ++i) {
                s[i] = word[i];
            }
            return (true, string(s));
        }
        if (ret.length < 64) return (false, "");
        (, uint256 offset) = _word(true, ret, 0);
        if (offset > ret.length - 32) return (false, "");
        uint256 strLen;
        assembly ("memory-safe") {
            strLen := mload(add(add(ret, 0x20), offset))
        }
        if (strLen > ret.length - 32 - offset) return (false, "");
        bytes memory out = new bytes(strLen);
        for (uint256 i; i < strLen; ++i) {
            out[i] = ret[offset + 32 + i];
        }
        return (true, string(out));
    }
}

interface IV2Factory {
    function allPairsLength() external view returns (uint256);
    function allPairs(uint256) external view returns (address);
}
