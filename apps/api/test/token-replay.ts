// Replays test/fixtures/token-live.json: an RPC answering each case's recorded calls and an explorer fetcher
// answering recorded lookups. Unrecorded calls fail loudly so tests notice new engine calls.
import { readFileSync } from 'node:fs';
import { loadConfig } from '../src/config.js';
import { ExplorerAbis, type Fetcher } from '../src/engine/explorer.js';
import type { PoolLike } from '../src/engine/service.js';
import { RpcError, type RpcCall } from '../src/engine/rpc.js';
import type { BoardStore } from '../src/token/board-store.js';
import { TokenService } from '../src/token/service.js';
import type { TokenCase } from './token-cases.js';

type Reply = { result?: unknown; error?: { code?: number; message: string; data?: string } };
export const tokenFixture = JSON.parse(readFileSync(new URL('./fixtures/token-live.json', import.meta.url), 'utf8')) as {
  block: number;
  cases: Record<TokenCase | 'board', Record<string, Reply>>;
  explorer: Record<string, { status: number; body: unknown }>;
};
export const config = loadConfig();
export type Override = (key: string) => Reply | undefined;

export function replayTokenService(
  name: TokenCase | 'board',
  o: { override?: Override; now?: () => number; store?: BoardStore; pool?: PoolLike } = {},
) {
  const runs: number[] = [];
  const rpc: RpcCall = async (_url, method, params) => {
    const key = `${method} ${JSON.stringify(params)}`;
    const reply = o.override?.(key) ?? tokenFixture.cases[name][key] ?? tokenFixture.cases.board[key];
    if (!reply) throw new Error(`no recorded reply for ${key.slice(0, 160)}`);
    if (reply.error) throw new RpcError(reply.error.message, reply.error.code, reply.error.data);
    return reply.result;
  };
  const fetcher: Fetcher = async (url) => tokenFixture.explorer[url] ?? { status: 404, body: null };
  const source = new ExplorerAbis({ apiV2: config.mainnet.explorer.apiV2, cacheHours: 24, timeoutMs: 1000, dbFile: ':memory:', fetcher });
  const pool: PoolLike = o.pool ?? {
    run: (job) => {
      runs.push(Date.now());
      return job({ url: 'http://127.0.0.1:1', block: BigInt(tokenFixture.block), forkUrl: config.mainnet.rpc[0]! });
    },
  };
  const { simulate, pool: p } = config.limits;
  const service = new TokenService({
    pool,
    upstreamUrl: config.mainnet.rpc[0]!,
    ...(o.store ? { store: o.store } : {}),
    ...(o.now ? { now: o.now } : {}),
    check: {
      mainnet: config.mainnet,
      rules: config.rules,
      tokenCheck: config.limits.tokenCheck,
      rpc,
      rpcTimeoutMs: p.rpcTimeoutMs,
      receiptWaitMs: simulate.receiptWaitMs,
      receiptPollMs: simulate.receiptPollMs,
      sleep: async () => undefined,
      source,
    },
  });
  return { service, runs };
}
