# 0021 — How the public numbers are measured

Date: 2026-11-16. Status: accepted.

## Context

PRD 2.2 lists the numbers Kawal reports: preview answer time p50/p95 over 50 sample transactions, tokens checked,
guarded swap results and gas on mainnet, and site uptime. Every public number must come from `docs/MEASURED.md` and
the script that wrote it (K16, K17), and project traffic must never look like use.

## Decision

- One script per section (`scripts/measure-*.ts`), each replacing only its own marked block through
  `scripts/lib/measured.ts`. Settings (site, sample size, pacing, targets, log path) live in `config/measure.json`.
- Preview time is measured against the live site, the way a wallet sees it: the 50 most recent mainnet transactions
  with a recipient, excluding the project's own wallets, replayed one at a time through `POST /v1/simulate`, timed
  from request to full answer. Percentiles use the nearest rank. Requests send the internal header, so `/stats`
  never counts them, and are paced under the per-IP rate limit. Replay outcomes are reported but not judged: a replay
  runs after the original transaction, so many revert for ordinary reasons.
- Token checks walk the live board and ask for each report; a check that does not answer is tried once more and
  any still missing is listed with its HTTP status. Check time is reported for fresh checks only, because cached
  answers would pull the median towards zero.
- Uptime comes from a log line that `deploy/uptime.sh` appends on every check, with the number of checks that ran
  against the number due, so a stopped check shows up instead of reading as 100%.
- Numbers that need the mainnet contracts are written as "not measured yet" by `scripts/measure-swaps.ts`, which
  refuses to run once `kawal.router` is set until the real measurement replaces it.

## Consequences

Numbers move between runs (the board grows, the chain moves on); each section carries its date and block. All
scripts are re-run close to submission.
