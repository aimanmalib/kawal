// Replays test/fixtures/simulate-live.json: an RPC answering each case's recorded calls and an explorer
// fetcher answering recorded ABI lookups. Unrecorded calls fail loudly so tests notice new engine calls.
import { readFileSync } from 'node:fs';
import { loadConfig } from '../src/config.js';
import { ExplorerAbis, type Fetcher } from '../src/engine/explorer.js';
import { RpcError, type RpcCall } from '../src/engine/rpc.js';
import { PreviewService, type PoolLike } from '../src/engine/service.js';
import type { CaseName } from './simulate-cases.js';
import { engineOptions } from './simulate-setup.js';

type Reply = { result?: unknown; error?: { code?: number; message: string; data?: string } };
export const fixture = JSON.parse(readFileSync(new URL('./fixtures/simulate-live.json', import.meta.url), 'utf8')) as {
  block: number;
  cases: Record<CaseName, Record<string, Reply>>;
  explorer: Record<string, { status: number; body: unknown }>;
};

export const config = loadConfig();

export function replayRpc(name: CaseName, override?: (key: string) => Reply | undefined) {
  const calls: string[] = [];
  const rpc: RpcCall = async (_url, method, params) => {
    const key = `${method} ${JSON.stringify(params)}`;
    calls.push(key);
    const reply = override?.(key) ?? fixture.cases[name][key];
    if (!reply) throw new Error(`no recorded reply for ${key.slice(0, 160)}`);
    if (reply.error) throw new RpcError(reply.error.message, reply.error.code, reply.error.data);
    return reply.result;
  };
  return { rpc, calls };
}

export const replayFetcher: Fetcher = async (url) => fixture.explorer[url] ?? { status: 404, body: null };

/**
 * The recording's clock: the QIE oracle round's `updatedAt` plus one minute, read from a recorded
 * `latestRoundData()` reply (every case shares one block). Pinning it keeps age-based rules (R09 oracle age) as they were when recorded;
 * with the wall clock they fire once the recording is older than `R09.maxAgeSeconds`.
 */
export function recordedNowSeconds(): number {
  const feed = config.mainnet.oracle.feeds.QIE?.toLowerCase();
  for (const replies of Object.values(fixture.cases)) {
    for (const [key, reply] of Object.entries(replies)) {
      const k = key.toLowerCase();
      if (!feed || !k.startsWith('eth_call ') || !k.includes(feed) || !k.includes('0xfeaf968c')) continue;
      const hex = String(reply.result ?? '').slice(2);
      if (hex.length >= 64 * 4) return Number(BigInt('0x' + hex.slice(64 * 3, 64 * 4))) + 60;
    }
  }
  throw new Error('no recorded QIE oracle round in the fixture');
}

export const fixturePool: PoolLike = {
  run: (job) => job({ url: 'http://127.0.0.1:1', block: BigInt(fixture.block), forkUrl: config.mainnet.rpc[0]! }),
};

export function replayService(name: CaseName, opts: { override?: (key: string) => Reply | undefined; pool?: PoolLike } = {}) {
  const { rpc, calls } = replayRpc(name, opts.override);
  const contracts = new ExplorerAbis({ apiV2: config.mainnet.explorer.apiV2, cacheHours: 24, timeoutMs: 1000, dbFile: ':memory:', fetcher: replayFetcher });
  const service = new PreviewService({
    pool: opts.pool ?? fixturePool,
    mainnet: config.mainnet,
    rpc,
    rpcTimeoutMs: 1000,
    cacheMs: 7200,
    maxCacheEntries: 10,
    engine: { ...engineOptions(config, rpc, contracts, recordedNowSeconds), sleep: async () => undefined },
  });
  return { service, calls };
}
