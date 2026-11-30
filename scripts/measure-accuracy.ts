// Preview accuracy on swaps by other people's wallets: takes the most recent successful transactions that wallets
// outside the project sent straight to the QIEDEX router, previews each one with Kawal's own engine (the code behind
// POST /v1/simulate, run in this process, not the live site) on a local anvil fork at the block before it, and
// compares what the preview said the sender would send and receive with what the transaction did: the Transfer logs
// of its receipt and the QIE it sent and got back (its call trace). Writes its section of docs/MEASURED.md.
// Needs the network and anvil on PATH (or KAWAL_ANVIL_BIN); it sends no transaction.
// Usage: node scripts/measure-accuracy.ts [count] [before-block] [--json file]
//   count: transactions to take (default 50); before-block: only blocks below it, which repeats an earlier sample;
//   --json: also write every row (amounts in base units) to that file.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  accuracyLines,
  actualLegs,
  classify,
  compareLegs,
  NATIVE,
  pairsIn,
  predictedLegs,
  touches,
  worstBps,
  type Frame,
  type LegResult,
  type Log,
  type PreviewSide,
  type TxResult,
} from './lib/accuracy.ts';
import { rpc, root, utcMinute, writeSection } from './lib/measured.ts';
import type { Preview } from '../apps/api/src/engine/preview.ts';

// Settings of this measurement (not of the product): sample size, politeness towards the public explorer and RPC,
// and a fork port clear of the API and the live test suites.
const DEFAULT_COUNT = 50;
const EXPLORER_PAGES_MAX = 10;
const EXPLORER_GAP_MS = 300;
const RPC_TIMEOUT_MS = 20_000;
const JOB_TIMEOUT_MS = 90_000;
const PORT_OFFSET = 400;
const PREVIEW_ATTEMPTS = 3;
const RETRY_PAUSE_MS = 30_000;
/** Pause after each transaction: a fork pulls its state from the same public RPC the live site uses. */
const PACE_MS = 5_000;

const args = process.argv.slice(2);
const jsonAt = args.indexOf('--json');
const jsonFile = jsonAt >= 0 ? args.splice(jsonAt, 2)[1] : undefined;
const count = Number(args[0] ?? DEFAULT_COUNT);
const before = args[1] === undefined ? null : Number(args[1]);
if (!Number.isInteger(count) || count < 1 || (before !== null && !Number.isInteger(before))) {
  process.stderr.write('usage: node scripts/measure-accuracy.ts [count] [before-block] [--json file]\n');
  process.exit(2);
}

// The engine is the API's TypeScript source, whose imports name .js files; tsx (an API dev dependency) loads it.
const fromApi = createRequire(join(root, 'apps', 'api', 'package.json'));
const tsx = (await import(pathToFileURL(fromApi.resolve('tsx/esm/api')).href)) as { register: () => unknown };
tsx.register();
const { loadConfig } = await import('../apps/api/src/config.ts');
const { AnvilPool } = await import('../apps/api/src/engine/pool.ts');
const { PreviewService } = await import('../apps/api/src/engine/service.ts');
const { ExplorerAbis, httpFetcher } = await import('../apps/api/src/engine/explorer.ts');
const { httpRpc } = await import('../apps/api/src/engine/rpc.ts');
const { Chain } = await import('../apps/api/src/engine/chain.ts');
const { erc20Abi } = await import('../apps/api/src/engine/abi.ts');

const config = loadConfig(join(root, 'config'));
const { mainnet } = config;
const { pool: p, simulate, explorer: ex } = config.limits;
const router = mainnet.qiedex.router.toLowerCase();
const own = new Set([...mainnet.kawal.internalWallets, ...Object.values(mainnet.attesters), mainnet.kawal.plansTreasury].map((a) => a.toLowerCase()));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Every explorer request (the listing and the engine's ABI lookups) goes out one at a time with a gap.
let explorerQueue: Promise<unknown> = Promise.resolve();
const politeFetch = (url: string, timeoutMs: number) => {
  const next = explorerQueue.then(async () => {
    await sleep(EXPLORER_GAP_MS);
    return httpFetcher(url, timeoutMs);
  });
  explorerQueue = next.catch(() => undefined);
  return next;
};

/** The public RPC endpoints until one answers with a result, last first: the fork starts from the first. */
async function ask<T>(method: string, params: unknown[]): Promise<T> {
  let last = 'no endpoint';
  for (const url of [...mainnet.rpc].reverse()) {
    try {
      const r = await rpc<T>(url, method, params, RPC_TIMEOUT_MS);
      if (r.result !== undefined && r.result !== null) return r.result;
      last = r.error?.message ?? 'empty result';
    } catch (err) {
      last = (err as Error).message;
    }
  }
  throw new Error(`${method}: ${last}`);
}

interface ExplorerTx { hash: string; block_number: number | null; status: string | null; from?: { hash: string }; to?: { hash: string } | null; raw_input?: string }
interface RpcTx { hash: string; from: string; to: string | null; input: string; value: string; gas: string; blockNumber: string; transactionIndex: string }
interface RpcReceipt { status: string; from: string; to: string | null; logs: Log[] }

/** Transactions sent to the router, newest first, from the explorer's address index. */
async function* routerTransactions(): AsyncGenerator<ExplorerTx> {
  let query = 'filter=to';
  for (let page = 0; page < EXPLORER_PAGES_MAX; page++) {
    const { status, body } = await politeFetch(`${mainnet.explorer.apiV2}/addresses/${router}/transactions?${query}`, RPC_TIMEOUT_MS);
    const b = body as { items?: ExplorerTx[]; next_page_params?: Record<string, string | number> | null } | null;
    if (status !== 200 || !Array.isArray(b?.items)) throw new Error(`explorer listing: HTTP ${status}`);
    yield* b.items;
    if (!b.next_page_params) return;
    query = new URLSearchParams({ filter: 'to', ...Object.fromEntries(Object.entries(b.next_page_params).map(([k, v]) => [k, String(v)])) }).toString();
  }
}

const pool = new AnvilPool({
  size: 1,
  host: p.host,
  basePort: p.basePort + PORT_OFFSET,
  hardfork: p.hardfork,
  chainId: mainnet.chainId,
  forkUrls: mainnet.rpc,
  startupTimeoutMs: p.startupTimeoutMs,
  rpcTimeoutMs: p.rpcTimeoutMs,
  jobTimeoutMs: JOB_TIMEOUT_MS,
  maxQueue: 1,
  maxRestarts: 3,
  anvilBin: process.env.KAWAL_ANVIL_BIN,
});
const contracts = new ExplorerAbis({ apiV2: mainnet.explorer.apiV2, cacheHours: ex.abiCacheHours, timeoutMs: ex.timeoutMs, dbFile: ':memory:', fetcher: politeFetch });

// Each preview runs on a fork reset to the block before the transaction. The next block gets the real block's
// timestamp, so deadline checks see the time the transaction saw; nothing else on the fork is changed.
let target = { block: 0n, timestamp: 0 };
let forkError = '';
const service = new PreviewService({
  pool: {
    run: (job) =>
      pool
        .run(async (lease) => {
          await httpRpc(lease.url, 'evm_setNextBlockTimestamp', [target.timestamp], p.rpcTimeoutMs);
          return job(lease);
        }, target.block - 1n)
        .catch((err: Error) => {
          forkError = err.message;
          throw err;
        }),
  },
  mainnet,
  rpc: httpRpc,
  rpcTimeoutMs: p.rpcTimeoutMs,
  cacheMs: 0,
  maxCacheEntries: 1,
  engine: {
    mainnet,
    rpc: httpRpc,
    rpcTimeoutMs: p.rpcTimeoutMs,
    fallbackGas: BigInt(simulate.fallbackGas),
    assumeFundedWei: BigInt(simulate.assumeFundedWei),
    maxExplorerLookups: ex.maxLookupsPerPreview,
    maxNativeRows: simulate.maxNativeRows,
    receiptPollMs: simulate.receiptPollMs,
    receiptWaitMs: simulate.receiptWaitMs,
    contracts,
    rules: config.rules,
    nowSeconds: () => target.timestamp,
  },
});

const known = new Map(Object.values(mainnet.tokens).map((t) => [t.address.toLowerCase(), { symbol: t.symbol, decimals: t.decimals }]));
const upstream = new Chain(mainnet.rpc[0]!, httpRpc, RPC_TIMEOUT_MS);
async function tokenMeta(token: string, fromPreview: { symbol: string | null; decimals: number | null } | undefined) {
  if (token === NATIVE) return { symbol: mainnet.nativeCurrency.symbol, decimals: mainnet.nativeCurrency.decimals };
  const meta = fromPreview?.decimals != null ? fromPreview : known.get(token);
  if (meta) return { symbol: meta.symbol, decimals: meta.decimals };
  const [symbol, decimals] = await Promise.all([
    upstream.read<string>(token, erc20Abi, 'symbol', [], 'latest'),
    upstream.read<number>(token, erc20Abi, 'decimals', [], 'latest'),
  ]);
  return { symbol, decimals };
}

/** For --json: the inputs of each comparison (real logs and trace, and the preview's answer), so it can be redone offline. */
interface Evidence { from: string; value: string; logs: Log[]; trace: Frame; preview: (PreviewSide & { block: number }) | null }
const evidences = new Map<string, Evidence>();

/** Real data of one sampled transaction, the earlier transactions of its block, and the preview against it. */
async function measure(tx: RpcTx, receipt: RpcReceipt, method: string): Promise<TxResult> {
  const index = Number(BigInt(tx.transactionIndex));
  const blockNumber = Number(BigInt(tx.blockNumber));
  const pairs = pairsIn(receipt.logs);
  const base: TxResult = { hash: tx.hash, block: blockNumber, index, method, from: tx.from.toLowerCase(), pairs, earlierSamePair: 0, earlierSameSender: 0, earlier: index, attempts: 1, error: null, previewSuccess: false, previewReason: null, shownDiffers: false, legs: [] };
  const block = await ask<{ timestamp: string; transactions: string[] }>('eth_getBlockByNumber', [tx.blockNumber, false]);
  for (const h of block.transactions.slice(0, index)) {
    const r = await ask<RpcReceipt>('eth_getTransactionReceipt', [h]);
    const sender = tx.from.toLowerCase();
    if (r.from.toLowerCase() === sender || r.to?.toLowerCase() === sender || touches(r.logs, [sender])) base.earlierSameSender++;
    else if (touches(r.logs, pairs)) base.earlierSamePair++;
  }
  const trace = await ask<Frame>('debug_traceTransaction', [tx.hash, { tracer: 'callTracer' }]);
  const actual = actualLegs({ from: tx.from, value: BigInt(tx.value), logs: receipt.logs, trace });
  const evidence: Evidence = { from: tx.from, value: tx.value, logs: receipt.logs, trace, preview: null };
  evidences.set(tx.hash, evidence);
  const withMeta = async (legs: ReturnType<typeof compareLegs>, shown: { token: string; symbol: string | null; decimals: number | null }[]) => {
    const out: LegResult[] = [];
    for (const l of legs) out.push({ ...l, ...(await tokenMeta(l.asset, shown.find((t) => t.token === l.asset))) });
    return out;
  };

  // A preview that could not run (the fork or an RPC call failed) is tried again after a pause; it is not a prediction.
  target = { block: BigInt(tx.blockNumber), timestamp: Number(BigInt(block.timestamp)) };
  let preview: Preview | null = null;
  let why = '';
  for (let attempt = 1; attempt <= PREVIEW_ATTEMPTS && !preview; attempt++) {
    if (attempt > 1) await sleep(RETRY_PAUSE_MS);
    base.attempts = attempt;
    try {
      const answer = await service.simulate({ from: tx.from, to: tx.to, data: tx.input, value: BigInt(tx.value), gas: BigInt(tx.gas), assumeFunded: false });
      if (answer.mode === 'fork') preview = answer;
      else why = `no fork (${forkError}), so the service answered in ${answer.mode} mode, which has no balance changes`;
    } catch (err) {
      why = `the engine failed: ${(err as Error).message}`;
    }
  }
  if (!preview) return { ...base, error: why, legs: await withMeta(compareLegs(new Map(), actual), []) };
  evidence.preview = {
    block: preview.block,
    success: preview.success,
    tokens: preview.tokens.map((x) => ({ token: x.token, delta: x.delta, logDelta: x.logDelta })),
    native: preview.native.filter((n) => n.address === tx.from.toLowerCase()).map((n) => ({ address: n.address, delta: n.delta, gasCost: n.gasCost })),
  };
  return {
    ...base,
    previewSuccess: preview.success,
    previewReason: preview.success ? null : preview.revertReason,
    shownDiffers: preview.tokens.some((t) => t.delta !== t.logDelta),
    legs: await withMeta(compareLegs(predictedLegs(preview, tx.from), actual), preview.tokens),
  };
}

const latest = Number(BigInt(await ask<string>('eth_blockNumber', [])));
const skipped: Record<string, number> = {};
const skip = (reason: string) => (skipped[reason] = (skipped[reason] ?? 0) + 1);
const rows: TxResult[] = [];
let read = 0;
await pool.start();
try {
  for await (const item of routerTransactions()) {
    if (rows.length >= count) break;
    if (item.block_number === null || (before !== null && item.block_number >= before)) continue;
    read++;
    // The explorer's own fields leave out what is plainly not in the sample; the RPC has the last word on the rest.
    const listed = classify({ from: item.from?.hash ?? '', to: item.to?.hash ?? null, input: item.raw_input ?? '0x', ok: item.status === 'ok' }, router, own);
    if (!listed.take) {
      skip(listed.reason);
      continue;
    }
    const tx = await ask<RpcTx>('eth_getTransactionByHash', [item.hash]);
    const receipt = await ask<RpcReceipt>('eth_getTransactionReceipt', [item.hash]);
    const checked = classify({ from: tx.from, to: tx.to, input: tx.input, ok: receipt.status === '0x1' }, router, own);
    if (!checked.take) {
      skip(checked.reason);
      continue;
    }
    const row = await measure(tx, receipt, checked.method).catch((err: Error): TxResult => ({
      hash: tx.hash, block: Number(BigInt(tx.blockNumber)), index: Number(BigInt(tx.transactionIndex)), method: checked.method,
      from: tx.from.toLowerCase(), pairs: pairsIn(receipt.logs), earlierSamePair: 0, earlierSameSender: 0, earlier: 0, attempts: 0,
      error: `the real transaction could not be read in full: ${err.message}`, previewSuccess: false, previewReason: null, shownDiffers: false, legs: [],
    }));
    rows.push(row);
    const outcome = row.error ?? (row.previewSuccess ? `${worstBps(row)} bps` : `preview said it fails: ${row.previewReason}`);
    process.stdout.write(`[${rows.length}/${count}] ${row.hash} block ${row.block} #${row.index}: ${outcome}${row.attempts > 1 ? ` (run ${row.attempts} times)` : ''}\n`);
    await sleep(PACE_MS);
  }
} finally {
  await pool.stop();
  contracts.close();
}

if (rows.length === 0) {
  process.stderr.write('no transaction to measure; docs/MEASURED.md left as it was\n');
  process.exit(1);
}
if (jsonFile) {
  const out = rows.map((r) => ({ ...r, evidence: evidences.get(r.hash) ?? null }));
  writeFileSync(jsonFile, JSON.stringify(out, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 1) + '\n');
}
const lines = accuracyLines({ generated: utcMinute(), maxAttempts: PREVIEW_ATTEMPTS, latest, count, before, router: mainnet.qiedex.router, explorerUrl: mainnet.explorer.url, read, skipped }, rows);
writeSection('measure-accuracy', lines);
process.stdout.write(`accuracy: ${rows.length} transactions -> docs/MEASURED.md\n`);
