# Attest the home page's example token every day, and date the attestation claim with "every day since"

- Status: accepted
- Date: 2026-11-30

## Context

The home page offers QUSDC as the first token to check. The token board leaves out the coins every board token is
priced against (WQIE and the stables, `readBoard` in `apps/api/src/token/service.ts`), so the daily attestation job
never wrote a verdict for QUSDC and its page said "Not attested on chain yet" on a judge's first click. The README
also claimed "the token board checks it". The Description quoted "20 tokens a day since 25 Nov" (decision
[0051](0051-dated-daily-counts.md)); adding a token changes that count from the next run on.

## Decision

- `config/limits.json` `attest.alsoAttest` lists keys of `config/mainnet.json` `tokens` that the daily job attests
  besides the board; it starts with `qusdc`. `scripts/attest-tokens.sh` adds them to the board's list (lowercased, no
  duplicates); everything else (report check, one batch per block, read back) is unchanged.
- The Description and the presentation say the job has attested token verdicts "every day since 25 Nov". The gate
  (`scripts/lib/description-check.ts`, claim "attested every day") checks that every UTC day from that date up to
  the day the `measure-attestations` section was generated has attestations; the generation day may still be
  missing when it was generated before 02:00 UTC, as the job runs at 01:20 UTC.

## Consequences

The daily job sends one more attestation a day (gas well under 0.001 QIE). Removing the key from `alsoAttest` stops
it; the attestations already sent stay on chain. A day the job misses makes the gate fail until the claim is dated
again from the day after the gap.
