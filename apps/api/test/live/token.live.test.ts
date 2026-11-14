// Live: token checks on anvil forks of QIE mainnet through GET /v1/token/:a and GET /v1/tokens.
// KAWAL_RECORD=1 writes every RPC reply and explorer answer to test/fixtures/token-live.json for the offline suite.
import { writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { ExplorerAbis, httpFetcher, type Fetcher } from '../../src/engine/explorer.js';
import { AnvilPool } from '../../src/engine/pool.js';
import { httpRpc, RpcError, type RpcCall } from '../../src/engine/rpc.js';
import { TokenService } from '../../src/token/service.js';
import { TOKEN_CASES, type TokenCase } from '../token-cases.js';

const config = loadConfig();
const { pool: p, simulate } = config.limits;
const pool = new AnvilPool({
  size: 1,
  host: p.host,
  basePort: p.basePort + 300,
  hardfork: p.hardfork,
  chainId: config.mainnet.chainId,
  forkUrls: config.mainnet.rpc,
  startupTimeoutMs: p.startupTimeoutMs,
  rpcTimeoutMs: p.rpcTimeoutMs,
  jobTimeoutMs: simulate.timeoutMs * 3,
  maxQueue: simulate.maxQueue,
  maxRestarts: 0,
  anvilBin: process.env.KAWAL_ANVIL_BIN,
});

type Reply = { result?: unknown; error?: { code?: number; message: string; data?: string } };
const recording: { block?: number; cases: Record<string, Record<string, Reply>>; explorer: Record<string, { status: number; body: unknown }> } = {
  cases: {},
  explorer: {},
};
let current: string = 'board';
const recordRpc: RpcCall = async (url, method, params, t) => {
  const key = `${method} ${JSON.stringify(params)}`;
  try {
    const result = await httpRpc(url, method, params, t);
    (recording.cases[current] ??= {})[key] = { result };
    return result;
  } catch (err) {
    if (err instanceof RpcError) (recording.cases[current] ??= {})[key] = { error: { code: err.code, message: err.message, data: err.data } };
    throw err;
  }
};
const recordFetch: Fetcher = async (url, t) => {
  const r = await httpFetcher(url, t);
  const b = (r.body ?? {}) as Record<string, unknown>;
  // Keep only what the engine reads: verification flags, and holder addresses with balances.
  const items = Array.isArray(b.items)
    ? (b.items as { address?: { hash?: string }; value?: string }[]).map((i) => ({ address: { hash: i.address?.hash }, value: i.value }))
    : undefined;
  const keep: Record<string, unknown> = Object.fromEntries(['is_verified', 'is_fully_verified'].filter((k) => k in b).map((k) => [k, b[k]]));
  // Verified means verified with an ABI; the ABI itself is not needed here, only that there is one.
  if (Array.isArray(b.abi)) keep.abi = [];
  recording.explorer[url] = { status: r.status, body: items ? { items } : keep };
  return r;
};

const contracts = new ExplorerAbis({ apiV2: config.mainnet.explorer.apiV2, cacheHours: 24, timeoutMs: 5000, dbFile: ':memory:', fetcher: recordFetch });
const tokens = new TokenService({
  pool: {
    run: (job) =>
      pool.run((lease) => {
        recording.block ??= Number(lease.block);
        return job(lease);
      }, recording.block === undefined ? undefined : BigInt(recording.block)),
  },
  upstreamUrl: config.mainnet.rpc[0]!,
  check: {
    mainnet: config.mainnet,
    rules: config.rules,
    tokenCheck: config.limits.tokenCheck,
    rpc: recordRpc,
    rpcTimeoutMs: p.rpcTimeoutMs,
    receiptWaitMs: simulate.receiptWaitMs,
    receiptPollMs: simulate.receiptPollMs,
    source: contracts,
  },
});
const app = buildApp({ config, tokens });
const check = (name: TokenCase) => {
  current = name;
  return app.inject({ method: 'GET', url: `/v1/token/${TOKEN_CASES[name]}` });
};

beforeAll(() => pool.start());
afterAll(async () => {
  await pool.stop();
  if (process.env.KAWAL_RECORD === '1') {
    const file = new URL('../fixtures/token-live.json', import.meta.url);
    writeFileSync(file, JSON.stringify({ _source: 'Recorded by test/live/token.live.test.ts (KAWAL_RECORD=1).', ...recording }, null, 1) + '\n');
  }
});

describe('token check on a QIE mainnet fork', () => {
  it('buys, transfers and sells a token with a WQIE pool', async () => {
    const res = await check('direct');
    expect(res.statusCode, res.body).toBe(200);
    const r = res.json();
    expect(r.route.path).toHaveLength(2);
    expect(r.trip.buy.ok).toBe(true);
    expect(typeof r.trip.sellable).toBe('boolean');
    expect(r.reportHash).toMatch(/^0x[0-9a-f]{64}$/);
    // eslint-disable-next-line no-console -- the live run's numbers go to the build log
    console.log(`direct at block ${r.block}: verdict ${r.verdict}, taxes ${r.trip.buy.taxBps}/${r.trip.transfer?.taxBps}/${r.trip.sell?.taxBps} bps`);
  });

  it('measures no tax on the QUSDC stable', async () => {
    const r = (await check('stable')).json();
    expect(r.trip.sellable).toBe(true);
    expect(r.maxTaxBps).toBe(0);
    // eslint-disable-next-line no-console -- build log
    console.log(`stable: verdict ${r.verdict}, sellable ${r.trip.sellable}, taxes ${r.trip.buy.taxBps}/${r.trip.transfer?.taxBps}/${r.trip.sell?.taxBps} bps`);
  });

  it('reports static facts only for WQIE itself', async () => {
    const r = (await check('base')).json();
    expect(r.route).toBeNull();
    expect(r.trip).toBeNull();
  });

  it('lists QIEDEX tokens on the board', async () => {
    current = 'board';
    const body = (await app.inject({ method: 'GET', url: '/v1/tokens' })).json();
    expect(body.tokens.length).toBeGreaterThan(10);
    // eslint-disable-next-line no-console -- build log
    console.log(`board: ${body.tokens.length} tokens`);
  });
});
