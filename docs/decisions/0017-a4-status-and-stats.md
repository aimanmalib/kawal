# 0017 — A4 held-token alert, /status and /stats

Date: 2026-11-15. Status: accepted.

## Context

PRD 4.8 A4: alert when "the verdict of a held token gets worse". PRD 4.11 `/status`: RPC endpoints (height, latency),
the age of each oracle feed and the QIEDEX price against the oracle, in a neutral tone. `/stats`: real counts of
previews, token checks, guarded swaps and distinct wallets (from chain events), subscriptions and SDK downloads, with
internal test traffic left out and said so (K16). The PRD does not say where verdicts live (the token checker runs in
the API process, the watcher in `kawal-watch`), how "held" is decided, or how internal traffic is recognised.

## Decision

- **A4.** The API records every finished token check in a `verdicts` table in the watch database (token, verdict,
  block) and appends a row to `verdict_changes` only when the verdict number rises. Reports from an older block than
  the stored one are ignored. Each market check (`marketPollMs`) of `kawal-watch` reads the changes after its own
  cursor and asks `balanceOf` for every watched address at the latest block; a non-zero balance alerts every
  subscription of that address (level `danger` for verdict 3, else `caution`). A first run starts after the
  existing history. Reads are capped by `watch.holdingReadsPerCheck`, but one change is always read in full so the
  cursor moves. An unreadable balance counts as not held for that change. Kawal does not re-check tokens on its own
  schedule for A4: the board sweep (`tokenCheck.boardRefreshHours`) and user checks feed it.
- **/v1/status.** `StatusService` asks every configured RPC for `eth_blockNumber` (`status.rpcTimeoutMs`), then reads
  feeds and the QIEDEX price at the highest block with the watcher's own `readMarket`. One reading is shared for
  `status.cacheSeconds`; a failed reading is not cached. Endpoint URLs are reduced to host names. The page shows the
  watcher's thresholds as information, without good/bad colours.
- **/v1/stats.** A Fastify `onResponse` hook counts answers below 400 for the routes listed in `stats.count`, per UTC
  day, in `usage.sqlite`. Only the counter and, for token checks, the token address are stored: no IPs, no bodies,
  no transactions. Internal = client address in `stats.internalRanges` (loopback and private ranges: the host, its
  containers, test runs) or the `stats.internalHeader` header. Guarded swaps come from `GuardedSwap` events of the
  router from `kawal.routerBlock`, with `kawal.internalWallets` (deployer, attester, demo) counted apart as internal;
  while the router is not on mainnet the answer says so instead of showing zero. Subscriptions are counted when
  made (the active total would include internal ones).
- Both pages are linked from the footer, not the main navigation, which is already full on a phone.

## Consequences

- Counting can only under-count: a visitor reaching the site without the CDN header is seen as the proxy's private
  address and is not counted. That direction is chosen on purpose (K16).
- `kawal.routerBlock` must be set together with `kawal.router` when the router is deployed (P2m).

## Rollback

Remove `status`/`usage` from `buildApp` in `server.ts` (routes answer 404, nothing is counted); drop `verdicts` from
the watcher deps to turn A4 off. The tables are additive and can stay.
