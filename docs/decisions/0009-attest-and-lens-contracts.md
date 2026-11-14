# 0009. KawalAttest and KawalLens: input rules and tolerant reads

- Status: accepted
- Date: 2026-11-15

## Context

PRD 4.3 B and C fix the interfaces of `KawalAttest` (permissionless risk attestations) and `KawalLens`
(stateless batched reads). It leaves open which attestations are rejected, how a newer report relates to an older
one, the exact return shapes of the Lens, and how the Lens survives tokens that revert, burn gas or return junk.
Both contracts are immutable once on mainnet (no owner, no proxy), so these rules cannot change later.

## Decision

- **Attest input rules.** `verdict` must be 1..3; 0 is the "no attestation" value that `latest` returns for an
  empty slot, so it cannot be written (`BadVerdict`). `subject` must be non-zero (`ZeroSubject`). `atBlock` must
  not be in the future (`FutureBlock`) and must not be older than the attester's current entry for that subject
  (`OlderThanLatest`); the same block may be re-attested. `atTime` is the block time of the write.
  `attestBatch` uses one `atBlock` for all subjects and is all-or-nothing (`LengthMismatch`, or the first bad
  entry reverts the batch).
- **Lens shapes.** `tokens` returns one struct per address with a success flag per field (name, symbol,
  decimals, total supply) and `hasCode`; string or bytes32 metadata both decode. `allowances` is element-wise
  (`tokens[i]`, `spenders[i]`), matching how the approvals page pairs tokens with spenders from logs.
  `pairs(factory, start, count)` clamps to `allPairsLength()` and returns that length with the page.
  `feeds` returns answer, decimals and `updatedAt`. `aggregate` is a static multicall where a failed call reverts
  the batch unless `allowFailure` is set.
- **Tolerant reads.** Every third-party read in `tokens`, `allowances`, `pairs` and `feeds` gets at most
  `READ_GAS` (100 000) gas and copies at most `MAX_RETURN` (512) bytes of return data; a revert, gas exhaustion,
  missing code or malformed answer marks only that entry as failed. Values that do not fit their type (decimals
  above 255, reserves above 112 bits) count as failed rather than being truncated. `aggregate` is the generic
  escape hatch and is not capped.
- **Linter notes.** forge-lint flags reverts and external calls inside loops; both are intended here (batches are
  all-or-nothing; the Lens exists to loop over calls). Range-checked casts carry inline lint markers.

## Consequences

- An attester who measured an old block cannot overwrite a newer verdict by mistake; readers can trust that
  `latest` only moves forward per attester and subject.
- One hostile token cannot break a token-board page or an approvals read.
- Tested by `contracts/test/unit/KawalAttest.t.sol` and `KawalLens.t.sol` (unit and fuzz, no fork).

## Rollback

Before mainnet: change the rules and the tests. After mainnet: deploy a new contract and point
`config/mainnet.json` at it (PRD 7 R1); the old one stays readable.
