# 0039 — Token board kept on disk, refreshed by a scheduled sweep

- Status: accepted
- Date: 2026-11-25

## Context

An outside review on 25 Nov 2026 called `GET /v1/tokens` ten times and got 19, 14, 12, 12, 12, 11, 11, 12, 11 and 12
tokens, and not one report. Two causes, both in `TokenService`:

- The token list was read from the Qiedex factory on the request path. When any pool read failed (the public RPC
  answers bursts with HTTP 429), the partial list was served and thrown away, so every request read again and got a
  different partial list. Measured before this change, three calls in a row gave 21, 2 and 3 tokens.
- Reports lived only in the 30-minute preview cache. The board sweep ran every 6 hours, so for most of each period
  every row said "Not checked yet".

## Decision

- **The board lives in `board.sqlite`** in the data directory: the token list from the last pool read, and the last
  report of every token checked (`apps/api/src/token/board-store.ts`). Requests answer from it and never read the
  pools, except the very first request on an empty store. A report from an earlier block never replaces a later one.
- **The list changes only in the sweep.** Each pool read is retried `boardReadRetries` times, waiting `boardRetryMs`
  longer each time. A complete read replaces the list; a partial one only adds tokens and is marked incomplete.
- **The sweep checks tokens one at a time.** Every `boardRefreshHours` (6) it re-checks each token whose last report
  is older than that. A failed check waits (doubling from `boardRetryMs`, at most `boardBackoffMaxMs`) before the next.
  A pass that left a token unchecked or a pool unread runs again after `boardRetryMinutes`. All values are in
  `config/limits.json`; `boardReadConcurrency` went from 3 to 2.
- **The board shows each token's name, symbol, verdict and when its last check ran**, and says how often tokens are
  checked again (`refreshHours` in the answer). The preview rules (R12) still use only reports younger than
  `cacheMinutes`; the board shows the last report however old, with its time.
- **Kawal's two test tokens stay on the board**, after every other token, with the "Kawal test token" tag, as the
  README says. Their own pages keep the "test, do not buy" names.

## Measured after deploy (`66853d6`, 25 Nov 2026)

- First sweep: 22 tokens checked, 0 failed.
- Ten calls in a row to `GET /v1/tokens` (05:07 UTC): 22 tokens every time, 0 rows without a report, the same
  `builtAt` every time. Verdicts: 14 "check before buying", 6 "selling looks blocked or heavily taxed", plus the two
  test tokens.
- After restarting the API container: three calls, 22 tokens, 0 rows without a report.

## Consequences

- A token listed on Qiedex appears on the board at the next sweep, not on the next request.
- A token whose check keeps failing keeps its last report and time; if it never had one it shows "Not checked yet"
  and the sweep tries it again after `boardRetryMinutes`.
- Undo: revert this change; the old in-memory behaviour needs no data migration. `board.sqlite` can be deleted at any
  time; the next sweep rebuilds it.
