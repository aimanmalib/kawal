# Final measurement pass before submission

- Status: accepted
- Date: 2026-11-26

## Context

Every public number (Description, README, pitch deck, `/pitch`, video) must come from `docs/MEASURED.md` and the script
that wrote it. Since the last full pass the test suites grew, the token board was re-checked and the uptime log kept
running, so the published numbers were a day or more old.

## Decision

Run every `scripts/measure-*.ts` again on 25 Nov 2026 and copy the new values into the places that quote them:

- Tests: 526 on a clean checkout (91 forge, 435 vitest). Description, deck slide "Technical Quality" (EN and MS).
- Preview answer time over 50 fresh mainnet transactions: median 4.3 s, p95 14.2 s. Description, deck slide "User
  Experience", README Limitations and the SDK `timeoutMs` comment (15 s is still above the p95).
- `eth_simulateV1`, `debug_traceCall` and `trace_call` still answer -32601 on all five public RPC endpoints.
- Uptime, token checks, oracle reads and attestations: new readings, same conclusions.
- Coverage: the contracts have not changed since its last run, so its section is kept as generated then.

The deck PDF and `/pitch` are generated again from the deck sources, and the gallery screenshots from the live site.

The demo video is not rebuilt: its only test figure is "more than four hundred and seventy tests", which 526 still
makes true, and no other number it speaks has changed (three contracts, thirty-five router calls, two refused).

## Consequences

A later change to the test suites or a new measurement means running the same scripts again before the numbers are
quoted. `scripts/check-description.mjs` fails the gate when the Description and `docs/MEASURED.md` disagree.
