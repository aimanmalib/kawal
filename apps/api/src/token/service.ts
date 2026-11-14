// Token checks with a cache (PRD 4.6 step 5) and the `/tokens` board (step 6). Until KawalLens is on
// mainnet the board reads the QIEDEX factory directly (allPairs) at the chain head; it is rebuilt every
// `boardRefreshHours`. Concurrent requests for the same token share one fork run.
import { zeroAddress } from 'viem';
import type { Mainnet } from '../config.js';
import { v2FactoryAbi, v2PairAbi } from '../engine/abi.js';
import { Chain } from '../engine/chain.js';
import type { PoolLike } from '../engine/service.js';
import { checkToken, type CheckOptions } from './check.js';
import { reportHash, type TokenReport } from './report.js';

export interface CheckedReport extends TokenReport {
  reportHash: `0x${string}`;
  checkedAt: number;
  cached: boolean;
}

export interface BoardEntry {
  token: string;
  pairs: string[];
  fixture: boolean;
  report: Pick<CheckedReport, 'verdict' | 'maxTaxBps' | 'block' | 'checkedAt' | 'reportHash'> & { symbol: string | null; sellable: boolean | null } | null;
}

export interface TokenServiceOptions {
  pool: PoolLike;
  check: CheckOptions;
  /** Upstream RPC for board reads at the chain head (not a fork). */
  upstreamUrl: string;
  now?: () => number;
}

const lc = (a: string) => a.toLowerCase();

export class TokenService {
  private readonly cache = new Map<string, Omit<CheckedReport, 'cached'>>();
  private readonly inflight = new Map<string, Promise<Omit<CheckedReport, 'cached'>>>();
  private board: { at: number; tokens: { token: string; pairs: string[] }[] } | null = null;
  private readonly now: () => number;

  constructor(private readonly o: TokenServiceOptions) {
    this.now = o.now ?? Date.now;
  }

  private get ttlMs(): number {
    return this.o.check.tokenCheck.cacheMinutes * 60_000;
  }

  /** A fresh-enough cached report, or a new check. `fresh` skips the cache (the route rate-limits it). */
  async check(token: string, fresh = false): Promise<CheckedReport> {
    const key = lc(token);
    const hit = this.cache.get(key);
    if (!fresh && hit && this.now() - hit.checkedAt < this.ttlMs) return { ...hit, cached: true };
    let run = this.inflight.get(key);
    if (!run) {
      run = this.o.pool
        .run((lease) => checkToken(lease, key, this.o.check))
        .then((report) => {
          const done = { ...report, reportHash: reportHash(report), checkedAt: this.now() };
          this.remember(key, done);
          return done;
        })
        .finally(() => this.inflight.delete(key));
      this.inflight.set(key, run);
    }
    return { ...(await run), cached: false };
  }

  /** Cached report only (never starts a fork run), for the preview's R12 facts. */
  cached(token: string): Omit<CheckedReport, 'cached'> | null {
    const hit = this.cache.get(lc(token));
    return hit && this.now() - hit.checkedAt < this.ttlMs ? hit : null;
  }

  /** R12 facts for the tokens a preview touched, from cached reports. */
  sellChecks(tokens: string[]): { token: string; sellable: boolean; reason: string | null }[] {
    return tokens.flatMap((t) => {
      const r = this.cached(t);
      if (!r?.trip) return [];
      return [{ token: lc(t), sellable: r.trip.sellable, reason: r.trip.sellable ? null : ((r.trip.sell ?? r.trip.buy).reason ?? null) }];
    });
  }

  /** Every token in a QIEDEX pool with WQIE or a configured stable, with its last report when there is one. */
  async list(): Promise<{ builtAt: number; tokens: BoardEntry[] }> {
    const hours = this.o.check.tokenCheck.boardRefreshHours;
    let current = this.board;
    if (!current || this.now() - current.at >= hours * 3_600_000) {
      const read = await readBoard(this.o.check, this.o.upstreamUrl);
      const fresh = { at: this.now(), tokens: read.tokens };
      // A partial read is kept only when there is nothing better; it is read again on the next request.
      if (read.complete) this.board = fresh;
      current = read.complete || !current ? fresh : current;
    }
    const fixtures = new Set(Object.values(this.o.check.mainnet.kawal.fixtures).filter((a): a is string => !!a).map(lc));
    const tokens = current.tokens.map((b) => {
      const r = this.cached(b.token);
      return {
        ...b,
        fixture: fixtures.has(b.token),
        report: r
          ? { verdict: r.verdict, maxTaxBps: r.maxTaxBps, block: r.block, checkedAt: r.checkedAt, reportHash: r.reportHash, symbol: r.facts.symbol, sellable: r.trip?.sellable ?? null }
          : null,
      };
    });
    return { builtAt: current.at, tokens };
  }

  /** Checks every board token without a fresh report, one at a time (the board refresher calls this). */
  async sweep(): Promise<number> {
    const { tokens } = await this.list();
    let n = 0;
    for (const t of tokens) {
      if (this.cached(t.token)) continue;
      await this.check(t.token).then(() => n++, () => undefined);
    }
    return n;
  }

  private remember(key: string, r: Omit<CheckedReport, 'cached'>): void {
    const now = this.now();
    for (const [k, v] of this.cache) if (now - v.checkedAt >= this.ttlMs) this.cache.delete(k);
    while (this.cache.size >= this.o.check.tokenCheck.maxCachedReports) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, r);
  }
}

/** Runs `fn` over `items` with at most `limit` in flight (the public RPC answers HTTP 429 to bursts). */
async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Tokens paired with WQIE or a stable, by token. `complete` is false when any pair could not be read. */
export async function readBoard(o: CheckOptions, url: string): Promise<{ tokens: { token: string; pairs: string[] }[]; complete: boolean }> {
  const chain = new Chain(url, o.rpc, o.rpcTimeoutMs);
  const m: Mainnet = o.mainnet;
  const bases = new Set([lc(m.tokens.wqie!.address), ...m.stables.map((k) => lc(m.tokens[k]!.address))]);
  const count = await chain.read<bigint>(m.qiedex.factory, v2FactoryAbi, 'allPairsLength', [], 'latest');
  if (count === null) throw new Error('factory allPairsLength unreadable');
  const indexes = Array.from({ length: Number(count) }, (_, i) => i);
  const pairs = await mapLimited(indexes, o.tokenCheck.boardReadConcurrency, async (i) => {
    const pair = await chain.read<string>(m.qiedex.factory, v2FactoryAbi, 'allPairs', [BigInt(i)], 'latest');
    if (!pair || pair === zeroAddress) return null;
    const t0 = await chain.read<string>(pair, v2PairAbi, 'token0', [], 'latest');
    const t1 = await chain.read<string>(pair, v2PairAbi, 'token1', [], 'latest');
    return t0 && t1 ? { pair: lc(pair), t0: lc(t0), t1: lc(t1) } : null;
  });
  const byToken = new Map<string, string[]>();
  for (const p of pairs) {
    if (!p) continue;
    for (const [token, other] of [[p.t0, p.t1], [p.t1, p.t0]] as const) {
      if (bases.has(token) || !bases.has(other)) continue;
      byToken.set(token, [...(byToken.get(token) ?? []), p.pair]);
    }
  }
  const tokens = [...byToken.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([token, ps]) => ({ token, pairs: ps }));
  return { tokens, complete: pairs.every((p) => p !== null) };
}
