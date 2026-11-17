# 0027 — Publishing token verdicts to KawalAttest on mainnet

Date: 2026-11-17. Status: accepted.

## Context

`KawalAttest` records, per attester and token, a verdict, the block it was measured at and the hash of the report
(decision 0009). `attestBatch` takes one block for the whole batch. The token check (PRD 4.6) always measures at the
newest block, so the reports for the tokens on the board come from different blocks. The attester wallet must send
nothing a reader could not check against the report the site serves.

## Decision

- `scripts/attest-tokens.sh --mainnet` reads the board (`GET /v1/tokens`, test tokens left out) and the report of each
  token (`GET /v1/token/<address>`, internal header). Reports are kept in a work folder outside the repository, so a
  run that stops resumes without sending a batch twice.
- Before sending, `scripts/lib/attest-plan.py` recomputes each `reportHash` from the report (HTTP-only fields
  removed, canonical JSON, keccak256) and stops on any mismatch or a verdict outside 1 to 3.
- Reports are grouped by block and each group is one `attestBatch` call, sent by `script/Attest.s.sol` with the
  attester key from the environment. A batch is never given a block other than the one its reports were measured at,
  even if that means one transaction per token.
- After the batches are mined, every attestation is read back with `latest(attester, token)` and compared with its
  report; the script then writes `evidence/attestations.md`.
- The run was rehearsed on a local fork of mainnet before the first mainnet run.

## Consequences

The first run attested 17 tokens in 17 transactions (about 72,000 gas each). A verdict is true at its block only;
a later run in a new work folder attests newer reports, and the contract refuses a report older than the one it holds.
