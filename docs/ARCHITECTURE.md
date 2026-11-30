# Architecture

Kawal answers one question before a user signs on QIE mainnet (chain 1990): *what will this transaction do?*
It does that with four verbs (**check** a token, **preview** a transaction, **enforce** the preview on chain, and
**watch** an address), exposed as a web app, a REST API, a TypeScript SDK and an MCP endpoint.

![Kawal architecture](architecture.png)

The diagram source is [`architecture.svg`](architecture.svg); `node scripts/render-architecture.ts` renders the PNG.

## Why it is built this way

QIE's public RPC endpoints do not offer `eth_simulateV1`, `debug_traceCall`, `trace_call` or
`eth_createAccessList` ([ADR 0002](decisions/0002-mainnet-spike-findings.md)). A wallet therefore cannot show the
effect of a transaction before it is signed. Kawal fills that gap by running the transaction on a private **fork** of
mainnet (an `anvil` process that copies chain state on demand) and reporting what changed. A preview alone is advice;
`KawalRouter` turns the important parts of it into conditions the chain enforces.

## Components

| Part | Where | What it does | Decision |
|---|---|---|---|
| Web app | `apps/web` (Vite + React, static) | Pages `/`, `/tx`, `/tx/<hash>`, `/token`, `/tokens`, `/approvals`, `/lend`, `/swap`, `/watch`, `/status`, `/stats`, `/docs`. Every read page works without a wallet. | [0007](decisions/0007-web-app.md) |
| API | `apps/api` (Node 22, Fastify, viem) | Serves the web app, `/v1/*`, `/badge/*`, `/openapi.json` and `/mcp` from one process. | [0003](decisions/0003-api-skeleton-and-anvil-pool.md) |
| Preview engine | `apps/api/src/engine` | Resets a fork to the latest block, sends the transaction as the sender, traces the calls, diffs balances and applies the warning rules. | [0004](decisions/0004-preview-engine.md), [0005](decisions/0005-warning-rules.md) |
| anvil pool | inside the API container | Two fork processes on a local socket; `anvil_*` methods are never reachable from outside. | [0003](decisions/0003-api-skeleton-and-anvil-pool.md) |
| Token check | `apps/api/src/token` | Buys, transfers and sells a small amount on a fork at block `N`, adds static facts and gives a verdict 1–3 with the numbers behind it. | [0006](decisions/0006-token-check.md) |
| Verdict badge | `apps/api/src/routes/badge.ts`, `apps/api/src/badge` | `GET /badge/token/<address>.svg` for other sites: the report Kawal already holds, grey when there is none or it is old. Never starts a check. | [0070](decisions/0070-agent-tools-badge-and-cli.md) |
| Approvals | `apps/api/src/approvals` | Finds approvals from explorer logs, reads current allowances, flags risky ones; revoke is a transaction the user's wallet signs after a preview. | [0014](decisions/0014-approvals-list-and-revoke.md) |
| QIELend health | `apps/api/src/lend` | Reads a QIELend account (supply, borrow, health factor, liquidation price). Read only. | [0016](decisions/0016-qielend-health-and-a3.md) |
| Guarded swap quote | `apps/api/src/swap` | Simulates a `KawalRouter` call and returns the preview plus a ready-to-sign transaction whose limits come from that preview. | [0013](decisions/0013-guarded-swap-quote-and-page.md) |
| Status and stats | `apps/api/src/status`, `apps/api/src/stats` | RPC heights and latency, oracle feed age, QIEDEX vs oracle price; real usage counts with internal traffic excluded. | [0017](decisions/0017-a4-status-and-stats.md) |
| Watcher | `apps/api/src/watch` (`kawal-watch` container) | Polls new blocks for followed addresses and market checks; writes a web feed and signed webhooks. | [0015](decisions/0015-watch-subscriptions-and-alerts.md) |
| SDK | `packages/sdk` (`kawal-sdk`) | `createKawal`, `wrapProvider` (preview dialog before `eth_sendTransaction`), a typed registry of QIE addresses and ABIs, and the `kawal` command (`check`, `preview`) that `npx` runs from the tarball. | [0018](decisions/0018-sdk-packaging-and-provider-wrapper.md), [0070](decisions/0070-agent-tools-badge-and-cli.md) |
| MCP | `apps/api/src/mcp` | Stateless Streamable HTTP endpoint with nine read-only tools that never sign; each calls its REST route in process. A guarded swap quote and approval revokes come back as unsigned transactions. | [0020](decisions/0020-mcp-endpoint.md), [0070](decisions/0070-agent-tools-badge-and-cli.md) |
| Contracts | `contracts/src` | `KawalRouter`, `KawalAttest`, `KawalLens`, `KawalPlans`, `KawalFixtureToken`. | [0009](decisions/0009-attest-and-lens-contracts.md), [0010](decisions/0010-guarded-router.md), [0011](decisions/0011-fixture-token-and-contract-test-layers.md) |
| Deploy | `deploy/`, `Dockerfile` | One image built from a clean archive of a commit; two containers behind the host proxy. | [0008](decisions/0008-deploy.md) |

## The four verbs

**Check:** `GET /v1/token/:address`. The engine finds the best QIEDEX pair, then on a fork buys up to 1 QIE worth
(capped at a share of the pool reserve), moves half to a second address and sells the rest. The difference between
the quoted and received amounts is the measured tax; a revert on the sell is reported with its reason and block.
Results are cached; `reportHash` is the hash of the canonical report, the value `KawalAttest` records.

**Preview:** `POST /v1/simulate`. The request `{from, to, data, value}` runs on a fork at the latest block as `from`
(impersonated, not funded, so a lack of gas is reported truthfully). The answer lists native and token balance
changes (both from `Transfer` logs and from real `balanceOf` diffs, so a tax or rebase shows up as the gap), new
approvals, the call tree, decoded events, USD values and warnings R01–R16. If every RPC endpoint fails, the engine
answers in **limited** mode (`eth_call` + `eth_estimateGas` on the real chain: success or revert reason only) and
says so.

**Enforce:** `KawalRouter.buy/sell/swap`. The router swaps through the QIEDEX router into itself, measures what
arrived, and reverts the whole transaction if the buy or sell tax is above `maxTaxBps`, if an optional sell probe
fails, if the price is too far below the QIE Oracle fair value or the feed is too old, or if `to` receives less than
`minOut`. The limits are filled in by `POST /v1/swap/quote` from the preview. The contract has no owner, proxy,
admin function or fee, and holds no balance after a call (tested as an invariant).

**Watch:** `POST /v1/watch` creates a subscription without an account and returns a secret token to delete it.
`kawal-watch` reads new blocks every 15 s for approvals (A1), outgoing transfers (A2) and worsening token verdicts
(A4) on followed addresses, and every 5 minutes checks QIELend health (A3), the QIEDEX vs oracle price (A5) and
oracle feed age (A6). Alerts go to a JSON/Atom feed and, optionally, to an HTTPS webhook signed with HMAC; private
address ranges and `localhost` are refused.

## Data and trust

- **Kawal never signs for a user.** The only transactions it builds are returned unsigned; the user's wallet signs
  and sends them. The server holds no user keys.
- **Stored on the server** (SQLite on a host volume): the explorer ABI cache (24 h), usage counters for `/stats`,
  watch subscriptions with their cursor and feed items, and token verdict history for A4. Previewed transactions are
  not stored.
- **External reads:** QIE public RPC endpoints (with failover), the block explorer API (verified ABIs, logs,
  holders), QIEDEX, QIE Oracle and QIELend contracts. No third-party signature database, analytics or LLM call at
  run time.
- **Configuration over code:** chain facts and addresses (`config/mainnet.json`), warning rules (`config/rules.json`),
  limits and thresholds (`config/limits.json`) and every user-facing text in English and Malay (`config/i18n/`).
- **Rate limits** per client IP on every computed route; the client IP is believed from the CDN header only when the
  request arrives from the CDN's published ranges.

Security details and known limits are in [`SECURITY.md`](SECURITY.md); every public number comes from
[`MEASURED.md`](MEASURED.md).

## Request path of a preview

1. The browser, SDK or MCP client calls `POST /v1/simulate`.
2. The API validates the body (size limit, addresses), applies the rate limit and checks a short cache keyed by the
   transaction and a 2-block window.
3. A free fork from the pool is reset to the latest block; the queue is bounded (over the limit = HTTP 429).
4. The engine reads balances before, sends the transaction as `from`, waits for the receipt, traces it, reads
   balances after.
5. Calls and events are decoded with verified ABIs from the explorer and ABIs built into the API.
6. Rules R01–R16 turn facts into warnings with a level (`info`, `caution`, `danger`); texts come from config.
7. The answer carries the block number it was computed at, so anyone can reproduce it.

## Not built yet

- Reverse `.qie` lookup (from an address to its name): the name contracts offer no function for it, so Kawal only
  shows a name it was given ([0025](decisions/0025-no-reverse-name-lookup.md)).
