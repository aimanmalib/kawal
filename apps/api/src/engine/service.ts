// Preview service: answer cache, fork run, limited-mode fallback. Routes call this; it holds no HTTP concerns.
import { createHash } from 'node:crypto';
import type { Mainnet } from '../config.js';
import { simulateLimited } from './limited.js';
import { PoolUnavailableError, UpstreamUnavailableError, type ForkLease } from './pool.js';
import type { Preview, SimulateRequest } from './preview.js';
import { evaluate } from '../rules/evaluate.js';
import { emptyFacts } from '../rules/types.js';
import type { RpcCall } from './rpc.js';
import { simulateOnFork, type EngineOptions } from './simulate.js';

export interface PoolLike {
  run<T>(job: (lease: ForkLease) => Promise<T>, block?: bigint): Promise<T>;
}

export interface ServiceOptions {
  pool: PoolLike;
  engine: EngineOptions;
  mainnet: Mainnet;
  rpc: RpcCall;
  rpcTimeoutMs: number;
  /** How long an answer is reused for the same transaction (cacheWindowBlocks × block time). */
  cacheMs: number;
  maxCacheEntries: number;
  now?: () => number;
}

export class PreviewService {
  private readonly cache = new Map<string, { at: number; preview: Preview }>();
  private readonly now: () => number;

  constructor(private readonly o: ServiceOptions) {
    this.now = o.now ?? Date.now;
  }

  async simulate(req: SimulateRequest): Promise<Preview & { cached: boolean }> {
    const key = cacheKey(req);
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < this.o.cacheMs) return { ...hit.preview, cached: true };
    let preview: Preview;
    try {
      preview = await this.o.pool.run((lease) => simulateOnFork(lease, req, this.o.engine));
    } catch (err) {
      if (!(err instanceof UpstreamUnavailableError) && !(err instanceof PoolUnavailableError)) throw err;
      preview = await simulateLimited(req, this.o.mainnet, this.o.rpc, this.o.rpcTimeoutMs);
      const facts = emptyFacts(Math.floor(this.now() / 1000), req.value);
      preview = { ...preview, warnings: evaluate(preview, facts, this.o.engine.rules, this.o.mainnet.qiedex.router) };
    }
    if (preview.mode === 'fork') this.remember(key, preview);
    return { ...preview, cached: false };
  }

  private remember(key: string, preview: Preview): void {
    const now = this.now();
    for (const [k, v] of this.cache) if (now - v.at >= this.o.cacheMs) this.cache.delete(k);
    while (this.cache.size >= this.o.maxCacheEntries) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, { at: now, preview });
  }
}

export function cacheKey(r: SimulateRequest): string {
  const parts = [r.from.toLowerCase(), r.to?.toLowerCase() ?? '', r.data.toLowerCase(), r.value.toString(), r.gas?.toString() ?? '', r.assumeFunded ? '1' : '0'];
  return createHash('sha256').update(parts.join('|')).digest('hex');
}
