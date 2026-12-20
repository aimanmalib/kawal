// Process entry: load config, start the anvil pool, serve HTTP. Stops the forks on shutdown.
import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { loadConfig } from './config.js';
import { buildApp } from './app.js';
import { ExplorerAbis, httpFetcher } from './engine/explorer.js';
import { Chain } from './engine/chain.js';
import { chainReader } from './approvals/reader.js';
import { resolveName } from './approvals/names.js';
import { ApprovalService } from './approvals/service.js';
import { LendService } from './lend/service.js';
import { PlansService } from './plans/service.js';
import { KeyStore } from './plans/key-store.js';
import { PaidCallStore } from './plans/pay-per-call.js';
import { TxLookupService } from './receipt/service.js';
import { AnvilPool } from './engine/pool.js';
import { httpRpc } from './engine/rpc.js';
import { PreviewService } from './engine/service.js';
import { BoardStore } from './token/board-store.js';
import { AttestationIndex } from './token/attestations.js';
import { TokenService } from './token/service.js';
import { QuoteService } from './swap/quote.js';
import { swapRouter } from './routes/swap.js';
import { engineOptions } from './engine/options.js';
import type { EngineOptions } from './engine/simulate.js';
import { WatchStore } from './watch/store.js';
import { VerdictLog } from './watch/verdicts.js';
import { StatusService } from './status/status.js';
import { SwapProgress } from './stats/swap-progress.js';
import { SwapCounter } from './stats/swaps.js';
import { UsageStore } from './stats/usage.js';

const config = loadConfig();
const { pool: p, simulate, explorer: ex } = config.limits;
const pool = new AnvilPool({
  size: p.size,
  host: p.host,
  basePort: p.basePort,
  hardfork: p.hardfork,
  chainId: config.mainnet.chainId,
  forkUrls: config.mainnet.rpc,
  startupTimeoutMs: p.startupTimeoutMs,
  rpcTimeoutMs: p.rpcTimeoutMs,
  jobTimeoutMs: simulate.timeoutMs,
  maxQueue: simulate.maxQueue,
  maxRestarts: p.maxRestarts,
  reviveMs: p.reviveSeconds * 1000,
  anvilBin: process.env.KAWAL_ANVIL_BIN,
  // Why a fork exited (code, signal, the end of its stderr) and when a stopped slot is tried again.
  onLog: (event, fields) =>
    event === 'fork_revive' ? app.log.info(fields, `preview pool ${event}`) : app.log.warn(fields, `preview pool ${event}`),
});

// KAWAL_DATA_DIR holds the explorer ABI cache; without it the cache lives in memory for this process.
const dataDir = process.env.KAWAL_DATA_DIR;
const contracts = new ExplorerAbis({
  apiV2: config.mainnet.explorer.apiV2,
  cacheHours: ex.abiCacheHours,
  timeoutMs: ex.timeoutMs,
  dbFile: dataDir ? join(dataDir, 'explorer-abi.sqlite') : ':memory:',
});

// Verdicts go to the file kawal-watch reads for A4 (held token got worse).
const verdicts = new VerdictLog(dataDir ? join(dataDir, 'watch.sqlite') : ':memory:');
// The token list and every token's last report survive restarts (board.sqlite).
const boardStore = new BoardStore(dataDir ? join(dataDir, 'board.sqlite') : ':memory:');
const tokens = new TokenService({
  pool,
  store: boardStore,
  onReport: (token, verdict, block) => verdicts.record(token, verdict, block),
  upstreamUrl: config.mainnet.rpc[0]!,
  check: {
  mainnet: config.mainnet,
  rules: config.rules,
    tokenCheck: config.limits.tokenCheck,
  rpc: httpRpc,
  rpcTimeoutMs: p.rpcTimeoutMs,
  receiptWaitMs: simulate.receiptWaitMs,
  receiptPollMs: simulate.receiptPollMs,
    source: contracts,
  },
});

const engine: EngineOptions = { ...engineOptions(config, httpRpc, contracts), sellChecks: (t: string[]) => tokens.sellChecks(t) };

const router = swapRouter(config);
const quotes = router
  ? new QuoteService({ pool, engine, mainnet: config.mainnet, router, limits: config.limits.swap, measureFundingWei: BigInt(simulate.assumeFundedWei) })
  : undefined;

const service = new PreviewService({
  pool,
  mainnet: config.mainnet,
  rpc: httpRpc,
  rpcTimeoutMs: p.rpcTimeoutMs,
  cacheMs: simulate.cacheWindowBlocks * config.mainnet.blockTimeSeconds * 1000,
  maxCacheEntries: simulate.maxCacheEntries,
  engine,
});

const upstream = new Chain(config.mainnet.rpc[0]!, httpRpc, p.rpcTimeoutMs);
const approvals = {
  service: new ApprovalService({
    rules: config.rules,
    limits: config.limits.approvals,
    reader: chainReader(upstream, config.mainnet.kawal.lens, config.limits.approvals.readConcurrency),
    logs: { api: config.mainnet.explorer.api, fetcher: httpFetcher, timeoutMs: ex.timeoutMs },
    contracts,
  }),
  resolve: (label: string) => resolveName(upstream, config.mainnet.names.registry, label, config.mainnet.names.tld),
};

// The attester wallet's verdicts on KawalAttest, read from the chain's Attested events (first read now).
const attestations = new AttestationIndex({
  chain: upstream,
  attest: config.mainnet.kawal.attest,
  attester: config.mainnet.attesters.kawal ?? null,
  fromBlock: config.mainnet.kawal.attestBlock,
  chunkBlocks: config.limits.stats.logChunkBlocks,
  refreshMs: config.limits.attest.refreshSeconds * 1000,
  retryMs: config.limits.attest.retrySeconds * 1000,
});
attestations.refresh().catch(() => {
  // Fail soft: the first page request after retrySeconds reads again, from where this read stopped.
});

// Subscriptions live in the file the kawal-watch process reads; without a data dir they stay in memory.
const watchStore = new WatchStore(dataDir ? join(dataDir, 'watch.sqlite') : ':memory:');

// Request counters for /v1/stats (no IPs or bodies are stored).
const usage = new UsageStore(dataDir ? join(dataDir, 'usage.sqlite') : ':memory:');
// How far the guarded-swap count has read (decision 0079); without a data dir every start reads from the deploy block.
const swapProgress = dataDir ? new SwapProgress(join(dataDir, 'swaps.sqlite')) : undefined;
const status = {
  status: new StatusService({ mainnet: config.mainnet, limits: config.limits, rpc: httpRpc }),
  usage,
  swaps: new SwapCounter(upstream, config.mainnet.kawal, config.limits.stats.logChunkBlocks, swapProgress),
};

// API keys for paid plans (decision 0073): only each key's SHA-256 is kept (keys.sqlite). KAWAL_KEY_SECRET signs the
// messages wallets sign to get a key; without it a random secret lasts this process (open messages end on restart).
const keyStore = new KeyStore(dataDir ? join(dataDir, 'keys.sqlite') : ':memory:');
const keySecret = process.env.KAWAL_KEY_SECRET ? createHash('sha256').update(process.env.KAWAL_KEY_SECRET).digest() : randomBytes(32);

const trustProxy = process.env.KAWAL_TRUST_PROXY;
const app = buildApp({
  config,
  pool,
  service,
  quotes,
  tokens,
  attestations,
  approvals,
  watch: { store: watchStore, resolve: approvals.resolve },
  lend: { service: new LendService({ chain: upstream, mainnet: config.mainnet, limits: config.limits.lend }), resolve: approvals.resolve },
  plans: { service: new PlansService({ chain: upstream, config }), resolve: approvals.resolve },
  keys: { store: keyStore, secret: keySecret },
  // Pay per call (decision 0075): each QUSDC transfer to the treasury pays for one call, kept in paid-calls.sqlite.
  payments: { chain: upstream, store: new PaidCallStore(dataDir ? join(dataDir, 'paid-calls.sqlite') : ':memory:') },
  txLookup: new TxLookupService({ chain: upstream, mainnet: config.mainnet, limits: config.limits.txLookup, contracts }),
  status,
  usage,
  version: process.env.KAWAL_VERSION ?? 'dev',
  logger: true,
  trustProxy: trustProxy || false,
  // KAWAL_WEB_DIR = the built web app (the container sets it); without it only the API is served.
  web: process.env.KAWAL_WEB_DIR
    ? { dir: process.env.KAWAL_WEB_DIR, commit: process.env.KAWAL_VERSION ?? 'dev', tag: process.env.KAWAL_TAG ?? 'dev' }
    : undefined,
});

const shutdown = async () => {
  await app.close();
  await pool.stop();
  contracts.close();
  watchStore.close();
  verdicts.close();
  usage.close();
  swapProgress?.close();
  keyStore.close();
  clearTimeout(sweepTimer);
  boardStore.close();
  process.exit(0);
};
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

// The board is read again and its tokens checked every `boardRefreshHours`, one fork run at a time; a pass
// that left a token unchecked or a pool unread runs again after `boardRetryMinutes`.
let sweepTimer: NodeJS.Timeout | undefined;
const sweep = (): void => {
  tokens
    .sweep()
    .then(
      (r) => {
        app.log.info(r, 'token board sweep');
        return r.pending;
      },
      (err: Error) => {
        app.log.warn({ err }, 'token board sweep failed');
        return true;
      },
    )
    .then((pending) => {
      sweepTimer = setTimeout(sweep, tokens.nextSweepMs(pending));
      sweepTimer.unref();
    });
};

// The sweep starts even when the pool does not: the pool revives its slots by itself, and items the sweep could
// not check run again after `boardRetryMinutes`.
pool
  .start()
  .catch((err: Error) => app.log.error({ err }, 'preview pool failed to start'))
  .finally(sweep);
await app.listen({ host: process.env.HOST ?? '127.0.0.1', port: Number(process.env.PORT ?? 8080) });
// Start the guarded-swap scan now, so the first /v1/stats after a deploy does not wait for it (it shares this scan).
void status.swaps.read().catch(() => undefined);
