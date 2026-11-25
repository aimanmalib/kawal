# 0040 — A pool that quotes 0 tokens is an empty pool, not a blocked sale

- Status: accepted
- Date: 2026-11-25

## Context

Before the community invitation in `docs/hantar/LAUNCH.md` can go out, every token the board shows with the red verdict
("Selling looks blocked or heavily taxed") is checked by hand. On 25 Nov 2026 the board had eight red tokens: Kawal's
two test tokens and six listed by others.

The six had the same report: the buy leg failed with `Qiedex: INSUFFICIENT_OUTPUT_AMOUNT`, the router quote for the
buy (`expected`) was `0`, and selling was never tried. Reading `getReserves()` on each pair at the latest block gave
1 WQIE (10^18 wei) against **1 base unit** of the token. A 0.005 QIE buy is quoted at 0 tokens by the QIEDEX router
itself, before the token's code runs, so the failure says something about the pool and nothing about whether the token
can be sold. The red label was not supported by the facts.

The two test tokens fail for a different reason: the buy reverts with `Qiedex: TRANSFER_FAILED` because the token
refuses to send to a wallet outside its list (`KawalFixtureToken`, `ReceiveBlocked`). That red verdict is correct.

## Decision

`judge()` in `apps/api/src/token/report.ts` names a failed buy whose router quote was `0` as reason `emptyPool`
("The QIEDEX pool holds almost none of this token, so a small buy is quoted at 0 tokens. Buying and selling could not be
tried.") and gives verdict 2 ("Check before buying"). A failed buy with a non-zero quote stays `buyFailed`, verdict 3.
The text is in `config/i18n` (en, ms). A unit test with the recorded shape fails on the old rule.

## Consequences

- The six tokens move from red to "Check before buying" on their next check; `LAUNCH.md` records the hand check.
- `evidence/attestations.md` lists earlier attestations of verdict 3 for these six tokens at blocks 11970320 to
  11970341. Those records stay on chain as made; the next attestation for a token supersedes them in `latest()`.
- The rule only looks at the router's own quote, which depends on reserves and not on the token's code, so a token
  that blocks buys in its code still gets verdict 3.
- Undo: remove the `emptyPool` branch; reports then return to `buyFailed`.
