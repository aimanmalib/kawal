# A stale oracle feed makes a guarded swap use a trial sale instead of refusing it

- Status: accepted
- Date: 2026-11-29

## Context

A guarded buy checks the QIEDEX price against the QIE Oracle feed and refuses a feed older than
`swap.maxOracleAgeSeconds` (24 h) with `OracleStale`. On 29 Nov 2026 QIE's QIE/USD feed had gone 27 hours without an
update, so every buy with QIE was refused, for every token, for a reason that says nothing about the token. A judge
pressing "See a quote as the demo wallet" on `/swap` saw "KawalRouter will refuse this swap: OracleStale" and nothing
else. The refusal kept people from a stale price, but also from every protection the router still had.

## Decision

When the measuring run is refused with `OracleStale` and `swap.staleOracleFallback` is on (`config/limits.json`), the
quote service measures again as it does for a token without a feed: oracle check off (`maxOracleDevBps` 10000) and a
trial sale of `swap.probeBps` in the same transaction. The minimum out and the tax limit are chosen as before. The
quote carries `oracleStale` (feed, age, the limit), and `/swap` says in plain words why the oracle check is off for
this swap. The contract is unchanged: the router already skips the oracle when the check is off and runs the trial
sale when `probeBps` is set.

## Consequences

While the feed is stale, a buy is protected by the trial sale, the tax limit and the minimum out, but not by the
oracle price; the page says so on every such quote. Setting `staleOracleFallback` to false restores the refusal.
`apps/api/test/swap.test.ts` covers both, and `e2e/swap.spec.ts` the message.
