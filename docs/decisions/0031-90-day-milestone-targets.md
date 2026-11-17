# 0031 — 90-day milestone targets measured from /stats

- Status: accepted
- Date: 2026-11-17

## Context

The README commits to three usage milestones for the 90 days after the event, with targets set at five times the real
use on submission day, rounded. The plan named three things to count: unique wallets using a check or a swap, guarded
swaps and revocations, and dApps installing `kawal-sdk`. Measured on 17 November, two of those are zero, and some cannot
be counted without storing what users do, which Kawal does not do.

## Decision

- `scripts/measure-milestones.ts` reads the live `/v1/stats` (with the internal header, so the read is not counted
  itself) and writes the section "Targets for the next 90 days" of `docs/MEASURED.md`. The arithmetic is a pure function
  in `scripts/lib/milestones.ts` with tests on a frozen answer. The README table quotes that section.
- Target = measured value times `multiplier` (5), rounded up to a multiple of `roundTo` (10). A value whose scaled
  target is below the item's `minimum` takes the minimum, and the section says "(the minimum)" so it is not read as
  five times real use. All of these, and the list of milestones, live in `config/measure.json` under `milestones`.
- Wallets are counted only where the chain records them: `GuardedSwap` events of `KawalRouter`, without the project's
  own wallets. Previews and token checks do not record a wallet, so they are counted as requests (the `/stats` counters)
  in a milestone of their own.
- Refused swaps revert and emit no event, and approval revocations are sent by the wallet straight to the token, so
  neither is counted. SDK use is counted as tarball downloads from the site, the only install path today.

## Consequences

- The script runs again on submission day with the other `scripts/measure-*.ts`; the README numbers are then replaced
  from the new section.
- If real use stays at zero, the minimums are the commitment; changing them is a config edit and a new run.
