# 0006. Token check and token board before KawalLens

- Status: accepted
- Date: 2026-11-15

## Context

PRD 4.6 defines the token check (`GET /v1/token/:a`): a buy → transfer → sell round trip on a fork, static
facts, a verdict from config thresholds, a 30-minute cache and a `reportHash` for later attestation. The board
(`GET /v1/tokens`) lists tokens from `KawalLens.pairs`, which is not on mainnet yet. The PRD leaves open how each
tax is measured, which address sells, and how to read the pool list before the Lens exists.

## Decision

- **Route.** The token's WQIE pool on QIEDEX; otherwise WQIE → QUSDC → token. The probe buy is
  `min(maxBuyWei, maxReserveBps × WQIE reserve)` and, on the two-hop route, is scaled down so the QUSDC leg stays
  within `maxReserveBps` of the token pool's QUSDC reserve. A pool too thin to probe counts as no route; the
  report then carries static facts only (reason `noPool`, which alone does not raise the verdict).
- **Round trip.** Probe address P (`tokenCheck.probeAddress`, funded on the fork with `anvil_setBalance` and
  impersonated) buys through the fee-on-transfer router functions, sends half to P2, approves the router and
  sells everything it still holds. Taxes, in basis points:
  - buy = 1 − P's balance change / router quote for the path;
  - transfer = 1 − P2's balance change / amount sent;
  - sell = 1 − `Transfer` logs from P to the pool / amount sold (logs, not the pool balance, so a token that
    swaps its own fees back through the pool in the same transaction does not hide its tax).
  Every read names a block (N, then each mined transaction's block), so a recorded run replays exactly. A leg
  that reverts records the decoded revert reason; a failed sell makes the token `sellable: false`.
- **Static facts** at block N: explorer verification, name/symbol/decimals/supply (control characters removed,
  64 characters at most), `owner()` and R13 owner-power selectors, R14 proxy slots, the share of LP tokens held
  by dead addresses. Largest holders come from the explorer's holder index (its latest view, not block N),
  excluding the pool and dead addresses. R13/R14 reads are shared with the preview rules (`rules/facts.ts`).
- **Verdict** (`tokenCheck.verdict` in `config/limits.json`): 3 = sell failed or any leg ≥ `severeTaxBps`;
  2 = any leg ≥ `cautionTaxBps`, owner powers, top holder > `topHolderBps`, or source not verified; 1 otherwise.
  Unknown facts (explorer unreachable) never raise it. Reasons are codes with numbers, worded per language.
- **reportHash** = keccak256 of the report as canonical JSON (keys sorted at every depth, amounts as decimal
  strings). It excludes `checkedAt` and `cached`, so the same facts at the same block give the same hash.
- **Cache.** Reports live 30 minutes (`cacheMinutes`); `?fresh=1` skips the cache, limited to
  `freshPerMinutePerIp`. Concurrent requests for one token share one fork run. The preview's R12 reads only
  cached reports and never starts a check.
- **Board before KawalLens.** `factory.allPairs` at the chain head, keeping tokens paired with WQIE or a
  configured stable, with reads limited to `boardReadConcurrency` in flight (the public RPC answers HTTP 429 to
  bursts). A partial read is served but not kept. The server rebuilds the board and checks its tokens one at a
  time every `boardRefreshHours`. When `KawalLens` is deployed (P2m), `readBoard` switches to `Lens.pairs`.

## Consequences

- At the recorded block (11908390) no token with real depth trades only against QUSDC, so the two-hop route is
  covered by unit tests with a stub chain rather than the recorded fork.
- Holder concentration can differ from block N by the explorer's indexing delay; the report says where it came
  from by including the block of the trip and the facts together.

## Rollback

Remove `registerToken` from `app.ts` (the preview keeps working without R12 facts), or revert this change.
