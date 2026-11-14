// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {KawalAttest} from "../../src/KawalAttest.sol";

contract KawalAttestTest is Test {
    event Attested(
        address indexed attester, address indexed subject, uint8 verdict, bytes32 reportHash, uint64 atBlock
    );

    KawalAttest internal att;
    address internal constant ATTESTER = address(0xA11CE);
    address internal constant OTHER = address(0xB0B);
    address internal constant TOKEN = address(0x7E57);

    function setUp() public {
        att = new KawalAttest();
        vm.roll(1_000);
        vm.warp(1_800_000_000);
    }

    function test_attestStoresAndEmits() public {
        vm.expectEmit(true, true, false, true, address(att));
        emit Attested(ATTESTER, TOKEN, 2, keccak256("r"), 990);
        vm.prank(ATTESTER);
        att.attest(TOKEN, 2, keccak256("r"), 990);

        KawalAttest.Attestation memory a = att.latest(ATTESTER, TOKEN);
        assertEq(a.verdict, 2);
        assertEq(a.atBlock, 990);
        assertEq(a.atTime, 1_800_000_000);
        assertEq(a.reportHash, keccak256("r"));
    }

    function test_latestIsEmptyWithoutAttestation() public view {
        KawalAttest.Attestation memory a = att.latest(ATTESTER, TOKEN);
        assertEq(a.verdict, 0);
        assertEq(a.atBlock, 0);
        assertEq(a.reportHash, bytes32(0));
    }

    function test_attestersAreSeparate() public {
        vm.prank(ATTESTER);
        att.attest(TOKEN, 3, keccak256("a"), 900);
        assertEq(att.latest(OTHER, TOKEN).verdict, 0);
        vm.prank(OTHER);
        att.attest(TOKEN, 1, keccak256("b"), 800);
        assertEq(att.latest(ATTESTER, TOKEN).verdict, 3);
        assertEq(att.latest(OTHER, TOKEN).verdict, 1);
    }

    function test_newerReplacesAndSameBlockAllowed() public {
        vm.startPrank(ATTESTER);
        att.attest(TOKEN, 1, keccak256("a"), 900);
        att.attest(TOKEN, 2, keccak256("b"), 900);
        assertEq(att.latest(ATTESTER, TOKEN).verdict, 2);
        att.attest(TOKEN, 3, keccak256("c"), 950);
        vm.stopPrank();
        assertEq(att.latest(ATTESTER, TOKEN).atBlock, 950);
        assertEq(att.latest(ATTESTER, TOKEN).reportHash, keccak256("c"));
    }

    function test_revertsOnOlderReport() public {
        vm.startPrank(ATTESTER);
        att.attest(TOKEN, 1, keccak256("a"), 900);
        vm.expectRevert(abi.encodeWithSelector(KawalAttest.OlderThanLatest.selector, uint64(899), uint64(900)));
        att.attest(TOKEN, 3, keccak256("b"), 899);
        vm.stopPrank();
    }

    function test_revertsOnBadVerdict() public {
        vm.startPrank(ATTESTER);
        vm.expectRevert(abi.encodeWithSelector(KawalAttest.BadVerdict.selector, uint8(0)));
        att.attest(TOKEN, 0, bytes32(0), 900);
        vm.expectRevert(abi.encodeWithSelector(KawalAttest.BadVerdict.selector, uint8(4)));
        att.attest(TOKEN, 4, bytes32(0), 900);
        vm.stopPrank();
    }

    function test_revertsOnZeroSubject() public {
        vm.expectRevert(KawalAttest.ZeroSubject.selector);
        att.attest(address(0), 1, bytes32(0), 900);
    }

    function test_revertsOnFutureBlock() public {
        vm.expectRevert(abi.encodeWithSelector(KawalAttest.FutureBlock.selector, uint64(1_001), uint256(1_000)));
        att.attest(TOKEN, 1, bytes32(0), 1_001);
        att.attest(TOKEN, 1, bytes32(0), 1_000); // current block is allowed
    }

    function test_batchWritesAll() public {
        address[] memory s = new address[](3);
        uint8[] memory v = new uint8[](3);
        bytes32[] memory h = new bytes32[](3);
        for (uint256 i; i < 3; ++i) {
            s[i] = address(uint160(0x100 + i));
            v[i] = uint8(i + 1);
            h[i] = keccak256(abi.encode(i));
        }
        vm.prank(ATTESTER);
        att.attestBatch(s, v, h, 999);
        for (uint256 i; i < 3; ++i) {
            KawalAttest.Attestation memory a = att.latest(ATTESTER, s[i]);
            assertEq(a.verdict, i + 1);
            assertEq(a.reportHash, h[i]);
            assertEq(a.atBlock, 999);
        }
    }

    function test_batchIsAllOrNothing() public {
        address[] memory s = new address[](2);
        uint8[] memory v = new uint8[](2);
        bytes32[] memory h = new bytes32[](2);
        (s[0], s[1]) = (address(0x100), address(0x101));
        (v[0], v[1]) = (1, 9);
        vm.prank(ATTESTER);
        vm.expectRevert(abi.encodeWithSelector(KawalAttest.BadVerdict.selector, uint8(9)));
        att.attestBatch(s, v, h, 999);
        assertEq(att.latest(ATTESTER, s[0]).verdict, 0);
    }

    function test_batchRevertsOnLengthMismatch() public {
        address[] memory s = new address[](2);
        uint8[] memory v = new uint8[](1);
        bytes32[] memory h = new bytes32[](2);
        vm.expectRevert(KawalAttest.LengthMismatch.selector);
        att.attestBatch(s, v, h, 999);
        v = new uint8[](2);
        h = new bytes32[](3);
        vm.expectRevert(KawalAttest.LengthMismatch.selector);
        att.attestBatch(s, v, h, 999);
    }

    function test_holdsNoFunds() public {
        (bool ok,) = address(att).call{value: 1}("");
        assertFalse(ok);
    }

    /// Any valid input is stored exactly; any invalid verdict or future block reverts and changes nothing.
    function testFuzz_attest(address who, address subject, uint8 verdict, bytes32 h, uint64 atBlock) public {
        vm.assume(subject != address(0));
        bool valid = verdict >= 1 && verdict <= 3 && atBlock <= block.number;
        vm.prank(who);
        if (!valid) vm.expectRevert();
        att.attest(subject, verdict, h, atBlock);
        KawalAttest.Attestation memory a = att.latest(who, subject);
        if (valid) {
            assertEq(a.verdict, verdict);
            assertEq(a.atBlock, atBlock);
            assertEq(a.reportHash, h);
        } else {
            assertEq(a.verdict, 0);
        }
    }

    /// The stored block for (attester, subject) never moves backwards.
    function testFuzz_blockNeverDecreases(uint64 first, uint64 second) public {
        first = uint64(bound(first, 0, 1_000));
        second = uint64(bound(second, 0, 1_000));
        vm.startPrank(ATTESTER);
        att.attest(TOKEN, 1, keccak256("a"), first);
        if (second < first) vm.expectRevert();
        att.attest(TOKEN, 2, keccak256("b"), second);
        vm.stopPrank();
        assertEq(att.latest(ATTESTER, TOKEN).atBlock, second < first ? first : second);
    }
}
