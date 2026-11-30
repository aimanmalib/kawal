// Guarded swaps for /v1/stats, from KawalRouter's GuardedSwap events (the chain is the record, not the
// site). Swaps from the project's own wallets are counted apart as internal. Logs are read in
// `logChunkBlocks` spans from the deploy block; the totals so far are kept in memory and extended. One scan runs at a
// time: callers that arrive during it share it, so no block range is counted twice after a restart.
import { decodeEventLog, encodeEventTopics, type Hex } from 'viem';
import type { Mainnet } from '../config.js';
import type { Chain } from '../engine/chain.js';
import { routerAbi } from '../swap/abi.js';

export interface SwapCounts {
  swaps: number;
  wallets: number;
  internalSwaps: number;
  toBlock: number;
}

const TOPIC = encodeEventTopics({ abi: routerAbi, eventName: 'GuardedSwap' })[0]!;
const hex = (n: number) => '0x' + n.toString(16);

export class SwapCounter {
  private next: number | null = null;
  private inflight: Promise<SwapCounts | null> | null = null;
  private swaps = 0;
  private internalSwaps = 0;
  private readonly users = new Set<string>();
  private readonly internal: Set<string>;

  constructor(private readonly chain: Chain, private readonly kawal: Mainnet['kawal'], private readonly chunk: number) {
    this.internal = new Set(kawal.internalWallets.map((a) => a.toLowerCase()));
  }

  /** null while the router is not on mainnet (no address or deploy block in config). */
  read(): Promise<SwapCounts | null> {
    this.inflight ??= this.scan().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async scan(): Promise<SwapCounts | null> {
    const { router, routerBlock } = this.kawal;
    if (!router || routerBlock === null) return null;
    const latest = Number(BigInt(await this.chain.call<string>('eth_blockNumber', [])));
    let from = this.next ?? routerBlock;
    while (from <= latest) {
      const to = Math.min(latest, from + this.chunk - 1);
      const logs = await this.chain.call<{ topics: Hex[]; data: Hex }[]>('eth_getLogs', [{ address: router, fromBlock: hex(from), toBlock: hex(to), topics: [TOPIC] }]);
      for (const l of logs) {
        const { args } = decodeEventLog({ abi: routerAbi, eventName: 'GuardedSwap', topics: l.topics as [Hex, ...Hex[]], data: l.data });
        const user = args.user.toLowerCase();
        if (this.internal.has(user)) this.internalSwaps++;
        else {
          this.swaps++;
          this.users.add(user);
        }
      }
      from = to + 1;
      this.next = from;
    }
    return { swaps: this.swaps, wallets: this.users.size, internalSwaps: this.internalSwaps, toBlock: latest };
  }
}
