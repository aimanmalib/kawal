// GET /v1/status (PRD 4.11): each RPC endpoint's height and latency, the age of each oracle feed, and the
// QIEDEX price of QIE against the oracle. Neutral facts only; one reading is shared for `cacheSeconds`.
import type { Limits, Mainnet } from '../config.js';
import { Chain } from '../engine/chain.js';
import { RpcError, type RpcCall } from '../engine/rpc.js';
import { readMarket } from '../watch/market.js';

export interface StatusReport {
  checkedAt: number;
  endpoints: { host: string; height: number | null; latencyMs: number | null }[];
  block: number | null;
  feeds: { feed: string; ageSeconds: number | null }[];
  qie: { oracle: number | null; dex: number | null; diffBps: number | null };
  /** What the highest endpoint answers to `eth_simulateV1`, the standard preview call (the gap /judge shows). */
  gap: Gap | null;
  /** The watcher's thresholds, so the page can say what "old" and "far" mean without judging. */
  limits: { oracleMaxAgeSeconds: number; oracleDevBps: number; cacheSeconds: number };
}

export interface Gap {
  method: 'eth_simulateV1';
  host: string;
  available: boolean;
  code: number | null;
  message: string | null;
}

export interface StatusDeps {
  mainnet: Mainnet;
  limits: Pick<Limits, 'status' | 'watch'>;
  rpc: RpcCall;
  now?: () => number;
}

export class StatusService {
  private last: { at: number; report: Promise<StatusReport> } | null = null;
  private readonly now: () => number;

  constructor(private readonly d: StatusDeps) {
    this.now = d.now ?? Date.now;
  }

  get(): Promise<StatusReport> {
    const at = this.now();
    if (!this.last || at - this.last.at >= this.d.limits.status.cacheSeconds * 1000) {
      const report = this.read(at);
      this.last = { at, report };
      // A failed reading is not kept: the next request tries again.
      report.catch(() => {
        if (this.last?.report === report) this.last = null;
      });
    }
    return this.last.report;
  }

  private async read(at: number): Promise<StatusReport> {
    const { mainnet, limits, rpc } = this.d;
    const timeout = limits.status.rpcTimeoutMs;
    const endpoints = await Promise.all(
      mainnet.rpc.map(async (url) => {
        const start = this.now();
        try {
          const height = Number(BigInt((await rpc(url, 'eth_blockNumber', [], timeout)) as string));
          return { url, host: new URL(url).host, height, latencyMs: this.now() - start };
        } catch {
          return { url, host: new URL(url).host, height: null, latencyMs: null };
        }
      }),
    );
    const best = endpoints.filter((e) => e.height !== null).sort((a, b) => b.height! - a.height!)[0];
    const base = { checkedAt: at, endpoints: endpoints.map(({ url: _url, ...e }) => e), limits: { oracleMaxAgeSeconds: limits.watch.oracleMaxAgeSeconds, oracleDevBps: limits.watch.oracleDevBps, cacheSeconds: limits.status.cacheSeconds } };
    if (!best) {
      return { ...base, block: null, feeds: Object.keys(mainnet.oracle.feeds).map((feed) => ({ feed, ageSeconds: null })), qie: { oracle: null, dex: null, diffBps: null }, gap: null };
    }
    const [m, gap] = await Promise.all([
      readMarket(new Chain(best.url, rpc, timeout), mainnet, limits.watch, best.height!, Math.floor(at / 1000)),
      this.gap(best.url),
    ]);
    const diffBps = m.oracle !== null && m.dex !== null ? Math.round(((m.dex - m.oracle) / m.oracle) * 10_000) : null;
    return {
      ...base,
      block: m.block,
      feeds: Object.keys(mainnet.oracle.feeds).map((feed) => ({ feed, ageSeconds: m.feeds[feed] ?? null })),
      qie: { oracle: m.oracle, dex: m.dex, diffBps },
      gap,
    };
  }

  /** Asks for an empty `eth_simulateV1`; an RPC error is the answer, a timeout or HTTP failure is no answer. */
  private async gap(url: string): Promise<Gap | null> {
    const host = new URL(url).host;
    try {
      await this.d.rpc(url, 'eth_simulateV1', [{ blockStateCalls: [] }, 'latest'], this.d.limits.status.rpcTimeoutMs);
      return { method: 'eth_simulateV1', host, available: true, code: null, message: null };
    } catch (err) {
      if (!(err instanceof RpcError) || err.code === undefined) return null;
      const message = err.message.replace(/^eth_simulateV1: /, '').slice(0, 200);
      return { method: 'eth_simulateV1', host, available: false, code: err.code, message };
    }
  }
}
