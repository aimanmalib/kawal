// Live: previews real transactions on anvil forks of QIE mainnet through POST /v1/simulate.
// KAWAL_RECORD=1 also writes every engine RPC reply and explorer answer to test/fixtures/simulate-live.json,
// which the offline suite replays.
import { writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { ExplorerAbis, httpFetcher, type Fetcher } from '../../src/engine/explorer.js';
import { AnvilPool } from '../../src/engine/pool.js';
import { httpRpc, RpcError, type RpcCall } from '../../src/engine/rpc.js';
import { PreviewService } from '../../src/engine/service.js';
import { cases, type CaseName } from '../simulate-cases.js';
import { engineOptions } from '../simulate-setup.js';

const config = loadConfig();
const { pool: p, simulate } = config.limits;
const pool = new AnvilPool({
  size: 1,
  host: p.host,
  basePort: p.basePort + 200,
  hardfork: p.hardfork,
  chainId: config.mainnet.chainId,
  forkUrls: config.mainnet.rpc,
  startupTimeoutMs: p.startupTimeoutMs,
  rpcTimeoutMs: p.rpcTimeoutMs,
  jobTimeoutMs: simulate.timeoutMs,
  maxQueue: simulate.maxQueue,
  maxRestarts: 0,
  anvilBin: process.env.KAWAL_ANVIL_BIN,
});

type Reply = { result?: unknown; error?: { code?: number; message: string; data?: string } };
// RPC replies are kept per case (the same call answers differently after another transaction);
// explorer answers are shared, trimmed to the fields the engine reads.
const recording: {
  block?: number;
  cases: Record<string, Record<string, Reply>>;
  explorer: Record<string, { status: number; body: unknown }>;
} = { cases: {}, explorer: {} };
let current: CaseName = 'swap';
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
  const keep = ['is_verified', 'is_fully_verified', 'name', 'abi'];
  recording.explorer[url] = { status: r.status, body: Object.fromEntries(keep.filter((k) => k in b).map((k) => [k, b[k]])) };
  return r;
};

const contracts = new ExplorerAbis({ apiV2: config.mainnet.explorer.apiV2, cacheHours: 24, timeoutMs: 5000, dbFile: ':memory:', fetcher: recordFetch });
const service = new PreviewService({
  pool: {
    // Pin every case to the first case's block so the recording replays as one consistent state.
    run: (job) => pool.run((lease) => {
      recording.block ??= Number(lease.block);
      return job(lease);
    }, recording.block === undefined ? undefined : BigInt(recording.block)),
  },
  mainnet: config.mainnet,
  rpc: recordRpc,
  rpcTimeoutMs: p.rpcTimeoutMs,
  cacheMs: 0,
  maxCacheEntries: 1,
  engine: engineOptions(config, recordRpc, contracts),
});
const app = buildApp({ config, service, logger: process.env.KAWAL_LOG === '1' });
const all = cases(config.mainnet);
const run = (name: CaseName) => {
  current = name;
  return app.inject({ method: 'POST', url: '/v1/simulate', payload: all[name] });
};

beforeAll(() => pool.start());
afterAll(async () => {
  await pool.stop();
  if (process.env.KAWAL_RECORD === '1') {
    const file = new URL('../fixtures/simulate-live.json', import.meta.url);
    writeFileSync(file, JSON.stringify({ _source: 'Recorded by test/live/simulate.live.test.ts (KAWAL_RECORD=1).', ...recording }, null, 1) + '\n');
  }
});

describe('POST /v1/simulate on a QIE mainnet fork', () => {
  it('previews a QIEDEX swap: QIE out, QUSDC in, priced in USD', async () => {
    const res = await run('swap');
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ mode: 'fork', success: true, assumeFunded: true });
    expect(body.block).toBeGreaterThan(0);
    const qusdc = body.tokens.find((t: { token: string }) => t.token === config.mainnet.tokens.qusdc!.address.toLowerCase());
    expect(BigInt(qusdc.delta)).toBeGreaterThan(0n);
    expect(qusdc.difference).toBe('0');
    expect(body.calls.length).toBeGreaterThan(3);
    expect(body.usd.qie?.price).toBeGreaterThan(0);
    // eslint-disable-next-line no-console -- the live run's numbers go to the build log
    console.log(`live swap preview at block ${body.block}: QUSDC +${qusdc.delta}, ${body.calls.length} calls, gas ${body.gasUsed}`);
  });

  it('reports the router revert reason', async () => {
    const body = (await run('swapReverts')).json();
    expect(body.success).toBe(false);
    expect(body.revertReason).toMatch(/INSUFFICIENT_OUTPUT_AMOUNT/);
  });

  it('lists an unlimited approval with facts about the spender', async () => {
    const body = (await run('approveUnlimited')).json();
    expect(body.approvals[0]).toMatchObject({ unlimited: true, spenderHasCode: true });
  });

  it('does not fund the sender unless asked', async () => {
    const body = (await run('unfunded')).json();
    expect(body).toMatchObject({ success: false, assumeFunded: false });
    expect(body.revertReason).toMatch(/fund/i);
  });
});
