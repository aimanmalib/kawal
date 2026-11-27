# Leave out the 16 token checks of 26 Nov and require the internal header on every live check

- Status: accepted
- Date: 2026-11-27

## Context

On 26 Nov 2026 `/v1/stats` counted 16 token checks on two tokens, all on one day. Decision 0055 kept the
"Use so far" reading at 0 because nothing showed where they came from. The request times match two review
sessions of this project that opened `/token/<address>` on the live site in a browser without the
`x-kawal-internal: 1` header (26 Nov 19:16 and 22:53 UTC). The build scripts that check the live site
already send the header; the review sessions did not. These 16 requests are the project's own tests, not use.

## Decision

- Add `{ "day": "2026-11-26", "kind": "tokenChecks", "n": 16, "reason": "ownTests" }` to
  `config/limits.json` `stats.excluded`, the same list and shape as the earlier rows (decision 0036). `/v1/stats`
  subtracts it from the counters and the daily list and shows it on `/stats` under "Not counted".
- Every check of the live site made by the project — tests, reviews, agents, scripts — sends
  `x-kawal-internal: 1` on each `/v1/**` request. In Playwright this is a route on `**/v1/**` that adds the header,
  as `scripts/render-gallery.ts` does; with curl it is `-H 'x-kawal-internal: 1'`.
- The stats test freezes the raw usage behind both readings (23 and 26 Nov) and fails if any configured row is
  removed, so the 26 Nov row cannot be dropped without the counters showing it again.
- After the deploy, `scripts/measure-milestones.ts` is run again so the "Targets for the next 90 days" section of
  `docs/MEASURED.md` carries a current date.

## Consequences

"Use so far" and `/v1/stats` show 0 outside use again, which is what the measurement supports. A request from a
real person on 26 Nov to one of the same two tokens would also be left out; the timing of the 16 requests makes
that unlikely, and the row lists the count openly. Requests without the header from the project's own checks
remain possible; the rule above and the gate's before/after reading of `/v1/stats` are what catch them.
