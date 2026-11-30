// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {KawalLens} from "../../src/KawalLens.sol";
import {
    PlainToken,
    RawReturner,
    Bytes32Token,
    GasBurner,
    ReturnBomb,
    MockPair,
    MockFactory,
    MockFeed,
    RawReservesPair
} from "../utils/LensMocks.sol";

/// @dev Exposes the internal string decoder for fuzzing.
contract LensHarness is KawalLens {
    function text(bytes memory ret) external pure returns (bool, string memory) {
        return _text(ret);
    }
}

contract KawalLensTest is Test {
    LensHarness internal lens;
    PlainToken internal plain;

    function setUp() public {
        lens = new LensHarness();
        plain = new PlainToken("Plain", "PLN");
    }

    function _one(address a) internal pure returns (address[] memory l) {
        l = new address[](1);
        l[0] = a;
    }

    /// @dev A factory listing `n` addresses without code: enough to test paging, every entry reads as failed.
    function _factoryWith(uint256 n) internal returns (MockFactory f) {
        f = new MockFactory();
        for (uint256 i; i < n; ++i) {
            f.add(address(uint160(0x1000 + i)));
        }
    }

    function _firstPair(MockFactory f) internal view returns (KawalLens.PairInfo memory) {
        (, KawalLens.PairInfo[] memory page) = lens.pairs(address(f), 0, 1);
        return page[0];
    }

    function test_tokensReadsPlainToken() public view {
        KawalLens.TokenInfo memory t = lens.tokens(_one(address(plain)))[0];
        assertTrue(t.hasCode && t.nameOk && t.symbolOk && t.decimalsOk && t.supplyOk);
        assertEq(t.name, "Plain");
        assertEq(t.symbol, "PLN");
        assertEq(t.decimals, 18);
        assertEq(t.totalSupply, 1_000e18);
    }

    function test_tokensReadsBytes32Metadata() public {
        KawalLens.TokenInfo memory t = lens.tokens(_one(address(new Bytes32Token())))[0];
        assertTrue(t.nameOk && t.symbolOk);
        assertEq(t.name, "Old Token");
        assertEq(t.symbol, "OLD");
        assertEq(t.decimals, 9);
        assertEq(t.totalSupply, 42);
    }

    function test_tokensToleratesBadContracts() public {
        RawReturner reverter = new RawReturner();
        reverter.set("nope", true);
        address[] memory l = new address[](5);
        l[0] = address(0xdead); // no code
        l[1] = address(reverter);
        l[2] = address(new GasBurner());
        l[3] = address(new ReturnBomb());
        l[4] = address(plain);
        KawalLens.TokenInfo[] memory out = lens.tokens(l);
        assertFalse(out[0].hasCode);
        for (uint256 i; i < 3; ++i) {
            assertFalse(out[i].nameOk || out[i].symbolOk || out[i].decimalsOk || out[i].supplyOk);
        }
        assertTrue(out[3].hasCode);
        assertEq(out[4].symbol, "PLN"); // a good token after bad ones is still read
    }

    function test_tokensRejectsDecimalsAbove255() public {
        RawReturner r = new RawReturner();
        r.set(abi.encode(uint256(256)), false);
        KawalLens.TokenInfo memory t = lens.tokens(_one(address(r)))[0];
        assertFalse(t.decimalsOk);
        assertTrue(t.supplyOk);
        assertEq(t.totalSupply, 256);
    }

    function test_textRejectsMalformedStrings() public view {
        bool ok;
        (ok,) = lens.text(hex"0102");
        assertFalse(ok);
        (ok,) = lens.text(abi.encode(uint256(0x1000), uint256(3))); // offset past end
        assertFalse(ok);
        (ok,) = lens.text(abi.encode(uint256(0x20), uint256(100))); // length past end
        assertFalse(ok);
        string memory s;
        (ok, s) = lens.text(abi.encode("hello"));
        assertTrue(ok);
        assertEq(s, "hello");
    }

    function test_allowancesElementwise() public {
        address spender = address(0x5BE);
        plain.approve(spender, 77);
        address[] memory t = new address[](2);
        address[] memory s = new address[](2);
        (t[0], s[0]) = (address(plain), spender);
        (t[1], s[1]) = (address(0xdead), spender);
        KawalLens.AllowanceInfo[] memory out = lens.allowances(address(this), t, s);
        assertTrue(out[0].ok);
        assertEq(out[0].amount, 77);
        assertFalse(out[1].ok);
    }

    function test_allowancesRevertsOnLengthMismatch() public {
        vm.expectRevert(KawalLens.LengthMismatch.selector);
        lens.allowances(address(this), new address[](2), new address[](1));
    }

    function test_pairsPagesAndClamps() public {
        MockFactory f = new MockFactory();
        f.add(address(new MockPair(address(1), address(2), 10, 20)));
        f.add(address(new GasBurner()));
        f.add(address(new MockPair(address(3), address(4), 30, 40)));

        (uint256 total, KawalLens.PairInfo[] memory all) = lens.pairs(address(f), 0, 10);
        assertEq(total, 3);
        assertEq(all.length, 3);
        assertTrue(all[0].ok);
        assertEq(all[0].token1, address(2));
        assertEq(all[0].reserve1, 20);
        assertEq(all[0].blockTimestampLast, 1_700_000_000);
        assertFalse(all[1].ok);
        assertEq(all[2].reserve0, 30);

        (, KawalLens.PairInfo[] memory page) = lens.pairs(address(f), 2, 5);
        assertEq(page.length, 1);
        assertEq(page[0].token0, address(3));
        (, page) = lens.pairs(address(f), 3, 5);
        assertEq(page.length, 0);
        (, page) = lens.pairs(address(f), type(uint256).max, type(uint256).max);
        assertEq(page.length, 0);
    }

    function test_pairsReturnsAtMostCount() public {
        MockFactory f = _factoryWith(5);
        (uint256 total, KawalLens.PairInfo[] memory page) = lens.pairs(address(f), 1, 2);
        assertEq(total, 5);
        assertEq(page.length, 2);
        assertEq(page[0].pair, f.allPairs(1));
        assertEq(page[1].pair, f.allPairs(2));
    }

    /// A page is exactly pairs `start` .. `start + count - 1`, cut at the end of the factory's list.
    function testFuzz_pairsPageIsTheRequestedWindow(uint8 total, uint256 start, uint256 count) public {
        total = uint8(bound(total, 0, 12));
        start = bound(start, 0, 16);
        count = bound(count, 0, 16);
        MockFactory f = _factoryWith(total);
        (uint256 reported, KawalLens.PairInfo[] memory page) = lens.pairs(address(f), start, count);
        uint256 left = start >= total ? 0 : total - start;
        assertEq(reported, total);
        assertEq(page.length, count < left ? count : left);
        for (uint256 i; i < page.length; ++i) {
            assertEq(page[i].pair, f.allPairs(start + i));
        }
    }

    function test_pairRejectsReservesWiderThanV2Types() public {
        RawReservesPair p = new RawReservesPair();
        MockFactory f = new MockFactory();
        f.add(address(p));
        uint256 r = type(uint112).max;
        uint256 t = type(uint32).max;
        p.set(r, r, t); // at the limits: read in full
        KawalLens.PairInfo memory info = _firstPair(f);
        assertTrue(info.ok);
        assertEq(info.token0, address(1));
        assertEq(info.reserve0, r);
        assertEq(info.reserve1, r);
        assertEq(info.blockTimestampLast, t);
        // One past any limit: the entry is marked failed and left empty, never truncated.
        p.set(r + 1, r, t);
        info = _firstPair(f);
        assertFalse(info.ok);
        assertEq(info.pair, address(p));
        assertEq(info.token0, address(0));
        assertEq(info.reserve0, 0);
        p.set(r, r + 1, t);
        assertFalse(_firstPair(f).ok);
        p.set(r, r, t + 1);
        assertFalse(_firstPair(f).ok);
    }

    /// A pair reads as ok exactly when both reserves fit uint112 and the timestamp fits uint32.
    function testFuzz_pairOkOnlyWhenReservesFit(uint256 r0, uint256 r1, uint256 ts) public {
        uint256 r = type(uint112).max;
        uint256 t = type(uint32).max;
        (r0, r1, ts) = (bound(r0, 0, 2 * r), bound(r1, 0, 2 * r), bound(ts, 0, 2 * t));
        RawReservesPair p = new RawReservesPair();
        p.set(r0, r1, ts);
        MockFactory f = new MockFactory();
        f.add(address(p));
        KawalLens.PairInfo memory info = _firstPair(f);
        bool fits = r0 <= r && r1 <= r && ts <= t;
        assertEq(info.ok, fits);
        if (fits) {
            assertEq(info.reserve0, r0);
            assertEq(info.reserve1, r1);
            assertEq(info.blockTimestampLast, ts);
        }
    }

    function test_feeds() public {
        address[] memory l = new address[](3);
        l[0] = address(new MockFeed(2_500e8, 1_700_000_123, 8));
        l[1] = address(new MockFeed(1, 1, 300)); // decimals out of range
        l[2] = address(new GasBurner());
        KawalLens.FeedInfo[] memory out = lens.feeds(l);
        assertTrue(out[0].ok);
        assertEq(out[0].answer, 2_500e8);
        assertEq(out[0].decimals, 8);
        assertEq(out[0].updatedAt, 1_700_000_123);
        assertFalse(out[1].ok);
        assertFalse(out[2].ok);
    }

    function test_aggregate() public {
        RawReturner bad = new RawReturner();
        bad.set("x", true);
        KawalLens.Call[] memory c = new KawalLens.Call[](2);
        c[0] = KawalLens.Call(address(plain), false, abi.encodeWithSignature("symbol()"));
        c[1] = KawalLens.Call(address(bad), true, "");
        KawalLens.Result[] memory r = lens.aggregate(c);
        assertTrue(r[0].success);
        assertEq(abi.decode(r[0].returnData, (string)), "PLN");
        assertFalse(r[1].success);

        c[1].allowFailure = false;
        vm.expectRevert(abi.encodeWithSelector(KawalLens.CallFailed.selector, uint256(1)));
        lens.aggregate(c);
    }

    function test_holdsNoFunds() public {
        (bool ok,) = address(lens).call{value: 1}("");
        assertFalse(ok);
    }

    /// Whatever a token returns or reverts with, tokens() never reverts.
    function testFuzz_tokensNeverRevert(bytes memory payload, bool fails) public {
        RawReturner r = new RawReturner();
        r.set(payload, fails);
        KawalLens.TokenInfo memory t = lens.tokens(_one(address(r)))[0];
        if (fails) assertFalse(t.nameOk || t.decimalsOk || t.supplyOk);
    }

    /// The decoder round-trips any ABI string and never reverts on arbitrary bytes.
    function testFuzz_textRoundTrip(string memory s, bytes memory junk) public view {
        (bool ok, string memory got) = lens.text(abi.encode(s));
        assertTrue(ok);
        assertEq(got, s);
        lens.text(junk);
    }
}
