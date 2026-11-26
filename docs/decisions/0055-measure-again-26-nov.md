# Measure again on 26 Nov and keep the 25 Nov reading of outside use

- Status: accepted
- Date: 2026-11-26

## Context

Decision 0047 ran every measuring script on 25 Nov. Since then the test suites grew, the board was checked again, the
attestation job ran another day and the pitch deck got new product pictures (decision 0054). Every public number has
to come from `docs/MEASURED.md` and the script that wrote it.

## Decision

Run the measuring scripts again on 26 Nov 2026 (UTC) and quote the new values:

- Tests: 553 on a clean tree (91 forge, 462 vitest). Description and deck slide "Technical Quality" (EN and MS).
- Preview answer time over 50 fresh mainnet transactions: median 3.9 s, p95 9.1 s. Description, deck slide "User
  Experience", README limits and the SDK `timeoutMs` comment (15 s is still above the p95).
- Token board, 26 Nov: 20 of 20 marked "Check before buying"; in 13 of 20 one address that has no code holds more
  than 50.00% of the supply, not counting the pool. The earlier reading of 1 was taken while the explorer's holder
  list was not answering, so most tokens had no holder data; the board then gives no holder reason at all.
- Gap, uptime, oracle, swaps, mainnet and attestations: new readings, same conclusions.
- Coverage: the contracts have not changed, so its section is kept as generated then.

The "Targets for the next 90 days" section is **not** regenerated. On 26 Nov `/v1/stats` counted 16 token checks
without the internal header, all on two tokens on one day. Nothing shows that these came from people outside the
project rather than from reviews or agents testing the site, and a count of tests must not be presented as use. The
section keeps its 25 Nov reading ("0 now") until the source of such requests can be told apart.

## Consequences

The deck PDF, `/pitch` and the gallery screenshots are generated again. The next measuring pass decides the 90-day
section again with the same rule.
