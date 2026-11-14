// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title KawalAttest
/// @notice Permissionless risk attestations that other contracts can read.
/// @dev Anyone can attest; `msg.sender` is the attester. Readers choose which attesters they trust
///      (the Kawal attester address is published in config/mainnet.json and the README).
///      `reportHash` is keccak256 of the canonical JSON report served at `/v1/token/<subject>?block=<atBlock>`.
///      No owner, no admin, no fees, holds no funds.
contract KawalAttest {
    /// @notice verdict: 0 none · 1 no issue found · 2 has notes · 3 sell failed in test or tax ≥ 50%
    struct Attestation {
        uint8 verdict;
        uint64 atBlock;
        uint64 atTime;
        bytes32 reportHash;
    }

    uint8 public constant VERDICT_NONE = 0;
    uint8 public constant VERDICT_MAX = 3;

    mapping(address attester => mapping(address subject => Attestation)) private _latest;

    event Attested(
        address indexed attester, address indexed subject, uint8 verdict, bytes32 reportHash, uint64 atBlock
    );

    error BadVerdict(uint8 verdict);
    error ZeroSubject();
    error FutureBlock(uint64 atBlock, uint256 current);
    /// @dev An attester cannot replace a report with one measured at an earlier block.
    error OlderThanLatest(uint64 atBlock, uint64 latestBlock);
    error LengthMismatch();

    /// @notice Record a verdict for `subject`, measured at `atBlock` (≤ current block).
    function attest(address subject, uint8 verdict, bytes32 reportHash, uint64 atBlock) external {
        _attest(subject, verdict, reportHash, atBlock);
    }

    /// @notice Record several verdicts measured at the same block. All or nothing.
    function attestBatch(
        address[] calldata subjects,
        uint8[] calldata verdicts,
        bytes32[] calldata hashes,
        uint64 atBlock
    ) external {
        uint256 n = subjects.length;
        if (verdicts.length != n || hashes.length != n) revert LengthMismatch();
        for (uint256 i; i < n; ++i) {
            _attest(subjects[i], verdicts[i], hashes[i], atBlock);
        }
    }

    /// @notice The newest attestation by `attester` about `subject`; all zero (verdict 0) when none exists.
    function latest(address attester, address subject) external view returns (Attestation memory) {
        return _latest[attester][subject];
    }

    function _attest(address subject, uint8 verdict, bytes32 reportHash, uint64 atBlock) private {
        if (subject == address(0)) revert ZeroSubject();
        if (verdict == VERDICT_NONE || verdict > VERDICT_MAX) revert BadVerdict(verdict);
        if (atBlock > block.number) revert FutureBlock(atBlock, block.number);
        Attestation storage slot = _latest[msg.sender][subject];
        if (atBlock < slot.atBlock) revert OlderThanLatest(atBlock, slot.atBlock);
        slot.verdict = verdict;
        slot.atBlock = atBlock;
        // forge-lint: disable-next-line(unsafe-typecast) seconds fit in 64 bits for billions of years
        slot.atTime = uint64(block.timestamp);
        slot.reportHash = reportHash;
        emit Attested(msg.sender, subject, verdict, reportHash, atBlock);
    }
}
