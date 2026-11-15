# 0015 — Watch: subscriptions, feeds, webhooks and alerts

Date: 2026-11-15. Status: accepted.

## Context

PRD 4.8 asks for a `kawal-watch` process: public subscriptions without accounts (address + channel, a secret token to
delete, 10 per IP per day), a web feed (JSON + Atom), HTTPS webhooks signed with HMAC that refuse private ranges and
retry 3 times, alerts A1–A6 with thresholds in `config/limits.json`, a 15 s block loop over eth_getLogs plus native
transfers, A3/A5/A6 every 5 minutes, and the cursor in SQLite. Telegram is only built if the owner provides a bot.

## Decision

- **Two processes, one SQLite file.** The API (`/v1/watch*`) creates and deletes subscriptions and reads feeds; the
  `kawal-watch` container (same image, `node apps/api/dist/watch-main.js`, 0.25 CPU / 256 MB, read-only) reads blocks,
  stores alerts and delivers webhooks. Both open `/data/watch.sqlite` in WAL mode with a busy timeout. Delete tokens
  are stored as SHA-256; client IPs only as a SHA-256 for the daily limit. Alerts have a unique dedupe key
  (subscription, code, transaction, log index), so re-reading a block range never duplicates an alert.
- **Block loop.** The cursor starts at the current block on first run (no backfill) and moves only after a range's
  alerts are stored; a range is at most `maxBlocksPerTick` blocks. Logs come from the public RPC's eth_getLogs with
  topic0 ∈ {Approval, ApprovalForAll, Transfer} and topic1 = the watched addresses (OR-ed, `addressesPerLogFilter` per
  request); native transfers from full blocks. Nobody subscribed = the cursor moves without reading logs.
- **A1** is a non-zero ERC-20 approval or `ApprovalForAll(true)`; revokes are not alerts. Its flags come from the same
  `approvalWarnings` (R01–R04) as the approvals page, with spender code read at the latest block and verification from
  the explorer. **A2** is an ERC-20 or ERC-721 Transfer with the address as sender, or native value sent by it.
- **A5/A6** go to a global feed (`/v1/watch/global/feed`). A5: QIEDEX `getAmountsOut(dexProbeWei WQIE → QUSDC)` against
  the QIE Oracle, more than `oracleDevBps`. A6: any oracle feed older than `oracleMaxAgeSeconds`. Each fires once when the
  condition starts and again only after it clears (state rows in the store), so a stale feed is not repeated every 5 min.
- **A3 and A4 move to P3c.** A3 needs the QIELend reader that P3c builds (`/v1/lend`); A4 needs "tokens held" per address,
  which comes with the same slice's balance reads. Both plug into `Watcher.market()` / `detect` without schema changes
  (alerts are rows with a code and JSON params).
- **Webhooks.** `https://` only, no credentials in the URL, ports from `webhook.ports` (443), no `localhost`/`.local`/
  `.internal` names. IPv4 private, loopback, link-local (incl. cloud metadata), CGNAT, benchmark, documentation,
  multicast and reserved ranges, and IPv6 loopback, ULA, link-local, multicast, documentation, 6to4, Teredo, NAT64 and
  IPv4-mapped forms are refused. The name is resolved at subscription time (every answer must be public) and again at
  delivery through a custom `lookup`, so the socket connects to the address that was checked (no DNS rebinding).
  Redirects are not followed. Body = JSON; header `x-kawal-signature: t=<unix>,v1=hex(HMAC-SHA256(secret, t + "." + body))`.
  Non-2xx or network error = retry after `retryAfterMs[n]`, at most `attempts` tries.
- **Feeds** are newest first, `feedItems` long, titles from the i18n files in the request language; Atom escapes every
  value. Alerts older than `retentionDays` are pruned daily.
- **Telegram** is not built: no `qie bot` note exists.
- **Page `/watch`**: subscribe (address or `name.qie`, optional webhook), the one-time token and secret, this address's
  feed, the market feed, and a stop form. The nav row now scrolls inside itself on narrow screens (five links no
  longer fit 320 px); the current page's link is scrolled into view.

## Evidence

- Offline: `apps/api/test/watch-ssrf.test.ts` (address table, URL forms including decimal/hex IPv4, rebinding at
  connect time through the real HTTPS poster), `apps/api/test/watch.test.ts` (detection, cursor, dedupe, flags, HMAC,
  retries, A5/A6 edges, routes, Atom escaping, daily limit).
- Live, by hand: `apps/api/test/live/watch.live.test.ts` on an anvil fork of mainnet (block 11913101): a watched
  address approves WQIE unlimited to an address without code and sends 1 QIE; one tick stores A1 with `R01,R02`
  (danger) and A2 native. 1/1 passed.
- Browser: `e2e/watch.spec.ts` on WebKit iPhone 13 and Chromium, 320 px without side scroll.

## Undo

Remove `kawal-watch` from `deploy/compose.yaml` and the `watch` deps in `server.ts`; `/v1/watch*` then answers 404 and
the page shows the API error. `watch.sqlite` can be deleted.
