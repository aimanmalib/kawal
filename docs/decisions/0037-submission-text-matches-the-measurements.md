# 0037 — Submission text that matches the measurements

- Status: accepted
- Date: 2026-11-25

## Context

An outside review on 25 Nov 2026 compared the submission text, the README and the judge pages with what the chain
and the site show, and found claims that no longer matched: the Description said the RPC offers no way to simulate or
trace at all, yet `debug_traceTransaction` answers; `docs/MEASURED.md` counted the tokens checked as a share of the
whole board while the live board lists a different number each day; the 90-day targets were still based on 60 previews that turned out
to be the project's own and review traffic ([0036](0036-honest-usage-counts.md)), `/pitch` showed a second set of
"next 90 days" items that differed from the README, `/judge` printed raw markdown links, a token whose buy failed
was reported as "Selling failed", and the SDK gave up after 8 s although the measured p95 preview time is 13.1 s.

## Decision

- The Description in `docs/hantar/HANTAR.md` is replaced with the reviewed text. Its numbers are measured: the
  router call count (35 calls, 33 through, 2 refused) is now a line of `scripts/measure-mainnet.ts`, read from
  `evidence/mainnet.md` and `evidence/swaps.md`; the test count is the sum of the offline suites run on the day
  (contract tests from `forge test`, the rest from the API, web and SDK suites). That `debug_traceCall` and
  `trace_call` answer error -32601 on all five public endpoints was checked by hand on 25 Nov 2026; it is checked
  again on submission day with the other numbers.
- `scripts/measure-tokens.ts` reports how many tokens one run checked, not "N of N": the board is rebuilt from the
  chain and lists a different number on another day.
- The 90-day targets are measured again after [0036](0036-honest-usage-counts.md). With no outside use counted, each
  target is the stated minimum from `config/measure.json`. `/pitch` now shows the same section of
  `docs/MEASURED.md` as the README, so there is one set of targets.
- Facts quoted from `docs/MEASURED.md` on `/judge` and `/pitch` render their markdown links as links; a relative
  link resolves against `docsBase` in `config/judge.json`.
- A failed buy in a token check has its own reason, `buyFailed` ("Buying failed in the check, so selling could not
  be tried"). The verdict stays 3, because nothing could be sold.
- The SDK's default `timeoutMs` is 15 s, above the measured p95. The package version stays 0.1.0: it is served only
  from the site, has no outside downloads counted, and its links are quoted in several places.
- The README drops the YouTube placeholder, describes `.qie` names as what they do (type a name instead of an
  address), says what happens if a test token shows on the token board, and states the router call count.

## Consequences

Every number in the Description has a line in `docs/MEASURED.md` or a command that gives it. The counts are
measured again on submission day; until then the targets read as minimums. Rolling back is a revert of the commit;
the reason code `buyFailed` changes the hash of new token reports only, and attested reports keep their hashes.
