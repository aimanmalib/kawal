// Token checks with a cache (PRD 4.6 step 5) and the `/tokens` board (step 6). The board reads the QIEDEX
// factory directly (allPairs) at the chain head and keeps the list and every token's last report in a
// BoardStore; a scheduled sweep (server.ts) refreshes both. Concurrent requests for one token share a fork run.
import { zeroAddress, type Abi } from 'viem';
import type { Mainnet } from '../config.js';
import { v2FactoryAbi, v2PairAbi } from '../engine/abi.js';
import { Chain } from '../engine/chain.js';
import { mapLimited } from '../engine/map-limited.js';
import type { PoolLike } from '../engine/service.js';
import { checkToken, type CheckOptions } from './check.js';
import { BoardStore } from './board-store.js';
import { reportHash, type ReasonCode, type TokenReport } from './report.js';

export interface CheckedReport extends TokenReport {
  reportHash: `0x${string}`;
  checkedAt: number;
  cached: boolean;
}

export interface BoardEntry {
  token: string;
  pairs: string[];
  fixture: boolean;
  report:
    | (Pick<CheckedReport, 'verdict' | 'maxTaxBps' | 'block' | 'checkedAt' | 'reportHash' | 'reasons'> & {
        symbol: string | null;
        name: string | null;
        sellable: boolean | null;
      })
    | null;
}

export interface Board {
  builtAt: number;
  refreshHours: number;
  /** How many tokens other people listed (not Kawal's test tokens) carry each reason, most severe reason first. */
  reasonCounts: Partial<Record<ReasonCode, number>>;
  tokens: BoardEntry[];
}

/**
 * Board order: other people's tokens first; checked before unchecked; higher verdict first; then the most
 * severe reason by `order` (config `tokenCheck.reasonOrder`). Each row's reasons are put in that order too.
 * The sort is stable, so ties keep the pool-read order.
 */
export function orderBoard(tokens: BoardEntry[], order: readonly ReasonCode[]): { tokens: BoardEntry[]; reasonCounts: Board['reasonCounts'] } {
  const rank = (c: ReasonCode) => (order.indexOf(c) === -1 ? order.length : order.indexOf(c));
  const rows = tokens.map((t) => (t.report ? { ...t, report: { ...t.report, reasons: [...t.report.reasons].sort((a, b) => rank(a.code) - rank(b.code)) } } : t));
  const key = (t: BoardEntry) => [Number(t.fixture), t.report ? 0 : 1, -(t.report?.verdict ?? 0), t.report?.reasons[0] ? rank(t.report.reasons[0].code) : order.length + 1];
  rows.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i]! - kb[i]!;
    return 0;
  });
  const counts = new Map<ReasonCode, number>();
  for (const t of rows) if (!t.fixture) for (const r of t.report?.reasons ?? []) counts.set(r.code, (counts.get(r.code) ?? 0) + 1);
  const reasonCounts: Board['reasonCounts'] = {};
  for (const c of [...counts.keys()].sort((a, b) => rank(a) - rank(b))) reasonCounts[c] = counts.get(c)!;
  return { tokens: rows, reasonCounts };
}

export interface TokenServiceOptions {
  pool: PoolLike;
  check: CheckOptions;
  /** Upstream RPC for board reads at the chain head (not a fork). */
  upstreamUrl: string;
  /** Called with every finished check (A4 keeps the verdict history); errors in it are ignored. */
  onReport?: (token: string, verdict: number, block: number) => void;
  /** Where the board and the last reports are kept; in memory when not given. */
  store?: BoardStore;
  now?: () => number;
}

const lc = (a: string) => a.toLowerCase();

export class TokenService {
  private readonly cache = new Map<string, Omit<CheckedReport, 'cached'>>();
  private readonly inflight = new Map<string, Promise<Omit<CheckedReport, 'cached'>>>();
  private refreshing: Promise<{ complete: boolean; count: number }> | null = null;
  private sweeping: Promise<{ checked: number; failed: number; pending: boolean }> | null = null;
  private readonly now: () => number;
  private readonly store: BoardStore;

  constructor(private readonly o: TokenServiceOptions) {
    this.now = o.now ?? Date.now;
    this.store = o.store ?? new BoardStore(':memory:');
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
          this.store.saveReport({ ...done, token: key });
          try {
            this.o.onReport?.(key, done.verdict, done.block);
          } catch {
            // The verdict history is best effort; the report itself is still answered.
          }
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

  /** The last report held for a token, however old: the cache, then the board store. Never starts a check (the badge reads it). */
  lastReport(token: string): Omit<CheckedReport, 'cached'> | null {
    return this.cached(token) ?? this.store.report(token);
  }

  /** R12 facts for the tokens a preview touched, from cached reports. */
  sellChecks(tokens: string[]): { token: string; sellable: boolean; reason: string | null }[] {
    return tokens.flatMap((t) => {
      const r = this.cached(t);
      if (!r?.trip) return [];
      return [{ token: lc(t), sellable: r.trip.sellable, reason: r.trip.sellable ? null : ((r.trip.sell ?? r.trip.buy).reason ?? null) }];
    });
  }

  /**
   * The board as last stored: the token list from the last QIEDEX read and each token's last report, however
   * old (its `checkedAt` says when). Only the very first request, before any read was stored, waits for one.
   */
  async list(): Promise<Board> {
    const current = this.store.board() ?? (await this.refreshBoard(), this.store.board()!);
    const fixtures = new Set(Object.values(this.o.check.mainnet.kawal.fixtures).filter((a): a is string => !!a).map(lc));
    const tokens = current.tokens.map((b) => {
      const r = this.store.report(b.token);
      return {
        ...b,
        fixture: fixtures.has(b.token),
        report: r
          ? {
              verdict: r.verdict,
              maxTaxBps: r.maxTaxBps,
              block: r.block,
              checkedAt: r.checkedAt,
              reportHash: r.reportHash,
              reasons: r.reasons ?? [],
              symbol: r.facts.symbol,
              name: r.facts.name,
              sellable: r.trip?.sellable ?? null,
            }
          : null,
      };
    });
    // Kawal's own test tokens go last, after every token someone else listed; the rest by severity.
    const ordered = orderBoard(tokens, this.o.check.tokenCheck.reasonOrder);
    return { builtAt: current.at, refreshHours: this.o.check.tokenCheck.boardRefreshHours, ...ordered };
  }

  /**
   * Reads the QIEDEX pools again. A complete read replaces the list; a partial one only adds tokens to the
   * stored list (a pool that failed to answer never drops a token) and is marked incomplete.
   */
  async refreshBoard(): Promise<{ complete: boolean; count: number }> {
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      const read = await readBoard(this.o.check, this.o.upstreamUrl);
      const prev = this.store.board();
      let tokens = read.tokens;
      if (!read.complete && prev) {
        const byToken = new Map(prev.tokens.map((t) => [t.token, t.pairs]));
        for (const t of read.tokens) byToken.set(t.token, [...new Set([...(byToken.get(t.token) ?? []), ...t.pairs])]);
        tokens = [...byToken.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([token, pairs]) => ({ token, pairs }));
      }
      this.store.saveBoard({ at: this.now(), complete: read.complete, tokens });
      return { complete: read.complete, count: tokens.length };
    })().finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  /**
   * The scheduled pass: reads the pools when the stored list is missing, incomplete or older than
   * `boardRefreshHours`, then checks, one fork run at a time, every token whose stored report is missing or
   * older than that. A failed check waits (doubling from `boardRetryMs`, at most `boardBackoffMaxMs`) before
   * the next one, because the public RPC answers bursts with HTTP 429. `pending` is true when the next pass
   * should come after `boardRetryMinutes` instead of the full period.
   */
  async sweep(): Promise<{ checked: number; failed: number; pending: boolean }> {
    if (this.sweeping) return this.sweeping;
    this.sweeping = (async () => {
      const tc = this.o.check.tokenCheck;
      const periodMs = tc.boardRefreshHours * 3_600_000;
      const sleep = this.o.check.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
      const stored = this.store.board();
      const complete =
        stored && stored.complete && this.now() - stored.at < periodMs ? true : await this.refreshBoard().then((r) => r.complete, () => false);
      const board = this.store.board();
      let checked = 0;
      let failed = 0;
      let streak = 0;
      for (const t of board?.tokens ?? []) {
        const last = this.store.report(t.token);
        if (last && this.now() - last.checkedAt < periodMs) continue;
        try {
          await this.check(t.token, true);
          checked++;
          streak = 0;
        } catch {
          failed++;
          await sleep(Math.min(tc.boardBackoffMaxMs, tc.boardRetryMs * 2 ** streak));
          streak++;
        }
      }
      return { checked, failed, pending: failed > 0 || !complete || !board };
    })().finally(() => (this.sweeping = null));
    return this.sweeping;
  }

  /** Milliseconds until the next sweep after one that returned `pending`. */
  nextSweepMs(pending: boolean): number {
    const tc = this.o.check.tokenCheck;
    return pending ? tc.boardRetryMinutes * 60_000 : tc.boardRefreshHours * 3_600_000;
  }

  private remember(key: string, r: Omit<CheckedReport, 'cached'>): void {
    const now = this.now();
    for (const [k, v] of this.cache) if (now - v.checkedAt >= this.ttlMs) this.cache.delete(k);
    while (this.cache.size >= this.o.check.tokenCheck.maxCachedReports) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, r);
  }
}

/** Tokens paired with WQIE or a stable, by token. `complete` is false when any pair could not be read. */
export async function readBoard(o: CheckOptions, url: string): Promise<{ tokens: { token: string; pairs: string[] }[]; complete: boolean }> {
  const chain = new Chain(url, o.rpc, o.rpcTimeoutMs);
  const m: Mainnet = o.mainnet;
  const tc = o.tokenCheck;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  // Each read is tried `boardReadRetries` more times after a failure, waiting a little longer each time.
  const read = async <T>(address: string, abi: Abi, fn: string, args: unknown[]): Promise<T | null> => {
    for (let attempt = 0; ; attempt++) {
      const v = await chain.read<T>(address, abi, fn, args, 'latest');
      if (v !== null || attempt >= tc.boardReadRetries) return v;
      await sleep(tc.boardRetryMs * (attempt + 1));
    }
  };
  const bases = new Set([lc(m.tokens.wqie!.address), ...m.stables.map((k) => lc(m.tokens[k]!.address))]);
  const count = await read<bigint>(m.qiedex.factory, v2FactoryAbi, 'allPairsLength', []);
  if (count === null) throw new Error('factory allPairsLength unreadable');
  const indexes = Array.from({ length: Number(count) }, (_, i) => i);
  const pairs = await mapLimited(indexes, tc.boardReadConcurrency, async (i) => {
    const pair = await read<string>(m.qiedex.factory, v2FactoryAbi, 'allPairs', [BigInt(i)]);
    if (!pair || pair === zeroAddress) return null;
    const t0 = await read<string>(pair, v2PairAbi, 'token0', []);
    const t1 = await read<string>(pair, v2PairAbi, 'token1', []);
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
