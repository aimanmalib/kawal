# 0004. Preview engine and POST /v1/simulate

- Status: accepted
- Date: 2026-11-15

## Context

PRD 4.4 fixes the preview flow (reset to block N, impersonate, send, receipt, call trace, balances before and
after), the answer shape, the decoding sources, the limits and limited mode. Running it against real anvil 1.8.7
forks of QIE mainnet showed details the PRD does not cover.

## Decision

- **Wait for the receipt.** anvil returns the hash from `eth_sendTransaction` before the automined block exists.
  Asking for the trace too early makes anvil forward `debug_traceTransaction` to the upstream RPC, which does not
  know the transaction. The engine polls `eth_getTransactionReceipt` (`simulate.receiptPollMs`, up to
  `simulate.receiptWaitMs`) and only then traces.
- **Logs from the receipt, call tree from `callTracer` without `tracerConfig`.** The receipt already carries every
  log of a successful transaction; reverted transactions emit none. This keeps the trace request minimal.
- **"Before" is read at block N, "after" at `latest`.** Every pre-state read uses the fork block tag, so the engine
  learns which tokens moved from the logs first and still reads their earlier balances, without snapshots.
- **Reverting transactions still run.** When `eth_estimateGas` fails, the transaction is sent with
  `simulate.fallbackGas` so the revert is mined, traced and its reason decoded. A transaction rejected before
  execution (for example insufficient funds) is answered as such, with `gasUsed` 0.
- **`assumeFunded` adds `simulate.assumeFundedWei`** to the sender and subtracts it again from the reported
  balance, so the native change still shows what the transaction itself costs.
- **Token changes use both methods.** Each token row carries `delta` (balanceOf before/after), `logDelta` (Transfer
  logs) and `difference`; a non-zero difference is a transfer tax, rebase or misreporting token (input to R07).
- **Explorer ABIs in `node:sqlite`, not `better-sqlite3`.** Node 22 ships SQLite, so there is no native build
  step in install, image or CI. It prints an experimental-feature warning on start; the API used (`DatabaseSync`,
  prepared statements) is small and is the same in later Node releases. Unverified answers (and 404) are cached
  for the same 24 hours; an unreachable explorer is not cached and only reduces decoding. Only verified ABIs are
  used, never an ABI the explorer inferred. Lookups per preview are capped (`explorer.maxLookupsPerPreview`).
  Recorded explorer answers are trimmed to the fields the engine reads.
- **Approval spenders are looked up too**, since an `approve` call does not touch the spender. Each approval row
  says whether the spender has code and whether its source is verified (null when unknown); the rules decide.
- **Answer cache keyed by the normalised transaction** for `cacheWindowBlocks × blockTimeSeconds`. Limited answers
  are not cached.
- **Rate limit in process** (fixed window per client IP, bounded map). Behind the reverse proxy the client IP comes
  from Fastify `trustProxy`, set by `KAWAL_TRUST_PROXY` to the proxy's address only.
- **Limited mode** tries every configured RPC in order with `eth_call` and `eth_estimateGas` at the current block,
  decoding revert data when the RPC returns it. If every endpoint fails the route answers 503.
- **USD** follows PRD 4.4: QIE from the oracle feed with its age, configured stables at 1.00, oracle-mapped tokens
  from their feeds, others through their WQIE pair reserves. Prices are display values.
- **Fixtures.** `test/live/simulate.live.test.ts` previews four mainnet transactions (swap, reverting swap,
  unlimited approval, unfunded sender) through the HTTP route; with `KAWAL_RECORD=1` it writes every engine RPC
  reply (per case) and explorer answer to `test/fixtures/simulate-live.json`, which the offline suite replays.

## Consequences

- Warnings stay an empty list until the rules engine (config/rules.json) fills them.
- `.qie` names are not resolved here; `names` holds labels from `config/mainnet.json`, token symbols and verified
  contract names, for display only.
- Rollback: the route can be removed from `app.ts` without touching the pool; the fixture can be re-recorded at
  any time with the live suite.
