// GET /v1/lend/:account behind a small per-account cache (`lend.cacheSeconds`), read at the latest block.
import type { Limits, Mainnet } from '../config.js';
import type { Chain } from '../engine/chain.js';
import { lendReport, type LendReport } from './health.js';
import { readLend } from './reader.js';

export interface LendServiceOptions {
  chain: Chain;
  mainnet: Mainnet;
  limits: Limits['lend'];
  now?: () => number;
}

export class LendService {
  private readonly cache = new Map<string, { at: number; report: LendReport }>();
  private readonly now: () => number;

  constructor(private readonly o: LendServiceOptions) {
    this.now = o.now ?? Date.now;
  }

  async get(account: string): Promise<LendReport & { checkedAt: number }> {
    const key = account.toLowerCase();
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < this.o.limits.cacheSeconds * 1000) return { ...hit.report, checkedAt: hit.at };
    const block = Number(BigInt(await this.o.chain.call<string>('eth_blockNumber', [])));
    const raw = await readLend(this.o.chain, this.o.mainnet, key, block, this.o.limits.readConcurrency);
    const report = lendReport(raw, this.o.limits.qieToken);
    const at = this.now();
    this.cache.delete(key);
    this.cache.set(key, { at, report });
    if (this.cache.size > this.o.limits.maxCachedAccounts) this.cache.delete(this.cache.keys().next().value!);
    return { ...report, checkedAt: at };
  }
}
