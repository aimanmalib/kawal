# Answer the open code scanning alerts

- Status: accepted
- Date: 2026-12-14

## Context

CodeQL listed seven open alerts. Three are in production code under `apps/api/src`, four in test files.

- #7 `js/polynomial-redos` in `apps/api/src/http/web.ts`. `renderPage` removed the template's description tag with
  `/<meta name="description"[^>]*>/`. On many openings with no `>` after them, each opening scans to the end of the
  text, so the time grows with the square of their count. Measured on Node 22 (the spread is host load): 0.2 to
  1 s for 3,000, 2.6 to 10.7 s for 10,000, and 46 s for 20,000 on a loaded host (four times the 10,000 time, as a square predicts); the `indexOf` version takes under 1 ms for 20,000. The template
  is the built `index.html`, read once at start, so no visitor controls it, but the cost of a linear version is small.
- #8 `js/missing-rate-limiting` on `POST /v1/keys` in `apps/api/src/routes/keys.ts`. Both key routes call the
  project's own per-IP `RateLimiter` (`apps/api/src/http/rate-limit.ts`, `limits.json keys.perMinutePerIp`) before any
  signature check, and `apps/api/test/keys.test.ts` ("limits both routes per IP") shows the 429 on both. CodeQL only
  recognises known rate-limit packages.
- #9 `js/insufficient-password-hash` in `apps/api/src/plans/key-challenge.ts`. The flagged value is the translated
  sign-in statement, not a password. It goes into an HMAC-SHA256 under a server secret that tags a one-time nonce;
  nothing is stored or compared against a user secret, so a slow password hash does not apply.
- #3 to #6 are in `apps/api/test/` (badge, openapi and retry-on-signal tests): the strings and paths are the tests'
  own, never input from outside.

## Decision

- #7: fix. `replaceFirst(text, open, close, replacement)` finds the first opening with `indexOf` and its close with a
  second `indexOf`, so it is linear. It replaces the three tag rewrites (`<html …>`, `<title>…</title>`, the description
  tag). A regression test renders a page whose template ends with 20,000 unclosed description openings and requires it
  under 500 ms. With the old pattern restored it fails (checked by putting the regex back: 47.7 s); 3,000 openings were not
  enough, since the old pattern finished them in 0.2 s on a fast runner.
- #8 and #9: dismiss on GitHub as false positives, with the reasons above.
- #3 to #6: dismiss on GitHub as used in tests.

## Consequences

No open code scanning alert remains for `apps/*/src`. If CodeQL raises #8 again for a new route, the route should use
the same `RateLimiter` and a test that shows the 429. To undo the fix, revert the commit; the alerts can be reopened
on GitHub.
