// Token verdicts the project's attester wallet published to KawalAttest on QIE mainnet, read from the chain's
// Attested events (the chain is the record, not the site). Logs are read in `chunkBlocks` spans from the
// KawalAttest deploy block, then only the new blocks; the latest attestation per token is kept in memory.
// Readers never wait for the chain. Nothing is shown until the first read has reached the chain head, so a read that
// stops half way (an RPC error after a restart) never shows an older verdict as the latest one. After that, a read
// older than `refreshMs` starts a new one in the background; after a failed read the next try comes `retryMs` later.
// An unreachable RPC only means the page shows no attestation yet.
import { decodeEventLog, encodeEventTopics, parseAbi, type Hex } from 'viem';
import type { Chain } from '../engine/chain.js';

export const attestedAbi = parseAbi(['event Attested(address indexed attester, address indexed subject, uint8 verdict, bytes32 reportHash, uint64 atBlock)']);
const TOPIC = encodeEventTopics({ abi: attestedAbi, eventName: 'Attested' })[0]!;
const hex = (n: number) => '0x' + n.toString(16);
const topicOf = (a: string) => ('0x' + a.slice(2).toLowerCase().padStart(64, '0')) as Hex;

export interface Attestation {
  verdict: number;
  /** Block the attested report was measured at. */
  reportBlock: number;
  reportHash: Hex;
  /** Block and transaction the attestation was mined in. */
  block: number;
  tx: Hex;
}

export interface AttestationSummary {
  /** Attested events from the attester wallet, and the transactions (batches) that carried them. */
  count: number;
  batches: number;
  tokens: number;
  last: { block: number; tx: Hex } | null;
  /** Head block the logs were read to. */
  toBlock: number;
}

export interface AttestationIndexOptions {
  chain: Pick<Chain, 'call'>;
  attest: string | null;
  attester: string | null;
  fromBlock: number | null;
  chunkBlocks: number;
  refreshMs: number;
  /** Wait after a failed read before the next try (config/limits.json attest.retrySeconds). */
  retryMs: number;
  now?: () => number;
}

interface RawLog {
  topics: Hex[];
  data: Hex;
  blockNumber: Hex;
  transactionHash: Hex;
  logIndex: Hex;
}

export class AttestationIndex {
  private next: number | null = null;
  private toBlock = 0;
  private count = 0;
  private readAt = -Infinity;
  private failed = false;
  /** True once one read has reached the chain head: before that, the logs read so far may miss newer attestations. */
  private complete = false;
  private reading: Promise<void> | null = null;
  private readonly txs = new Set<string>();
  private readonly byToken = new Map<string, Attestation>();
  private last: { block: number; tx: Hex } | null = null;
  private readonly now: () => number;

  constructor(private readonly o: AttestationIndexOptions) {
    this.now = o.now ?? Date.now;
  }

  /** False while KawalAttest, its deploy block or the attester is missing from config. */
  get enabled(): boolean {
    return !!this.o.attest && !!this.o.attester && this.o.fromBlock !== null;
  }

  /** The KawalAttest contract and the attester wallet whose verdicts are read, so a reader can check them on chain. */
  get source(): { attest: string | null; attester: string | null } {
    return { attest: this.o.attest, attester: this.o.attester };
  }

  /** The latest attestation of one token (null = none, or the first full read has not finished); a stale read starts a new one. */
  latest(token: string): Attestation | null {
    this.refreshIfStale();
    if (!this.complete) return null;
    return this.byToken.get(token.toLowerCase()) ?? null;
  }

  /** Totals; null before the first full read finished or when attestation is not configured. */
  summary(): AttestationSummary | null {
    this.refreshIfStale();
    if (!this.enabled || !this.complete) return null;
    return { count: this.count, batches: this.txs.size, tokens: this.byToken.size, last: this.last, toBlock: this.toBlock };
  }

  /** Reads the new blocks now (one read at a time); errors keep what was read and are thrown to the caller. */
  refresh(): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    this.reading ??= this.read().finally(() => (this.reading = null));
    return this.reading;
  }

  private refreshIfStale(): void {
    const wait = this.failed ? this.o.retryMs : this.o.refreshMs;
    if (!this.enabled || this.reading || this.now() - this.readAt < wait) return;
    this.refresh().catch(() => {
      // Fail soft: the next request after `retryMs` tries again, from the block where this read stopped.
    });
  }

  private async read(): Promise<void> {
    this.readAt = this.now();
    this.failed = true; // until this read reaches the head

    const head = Number(BigInt(await this.o.chain.call<string>('eth_blockNumber', [])));
    let from = this.next ?? this.o.fromBlock!;
    while (from <= head) {
      const to = Math.min(head, from + this.o.chunkBlocks - 1);
      const logs = await this.o.chain.call<RawLog[]>('eth_getLogs', [
        { address: this.o.attest, fromBlock: hex(from), toBlock: hex(to), topics: [TOPIC, topicOf(this.o.attester!)] },
      ]);
      const ordered = [...logs].sort((a, b) => Number(BigInt(a.blockNumber) - BigInt(b.blockNumber)) || Number(BigInt(a.logIndex) - BigInt(b.logIndex)));
      for (const l of ordered) this.add(l);
      from = to + 1;
      this.next = from;
      this.toBlock = to;
    }
    this.failed = false;
    this.complete = true;
  }

  private add(l: RawLog): void {
    const { args } = decodeEventLog({ abi: attestedAbi, eventName: 'Attested', topics: l.topics as [Hex, ...Hex[]], data: l.data });
    const block = Number(BigInt(l.blockNumber));
    this.count++;
    this.txs.add(l.transactionHash.toLowerCase());
    this.byToken.set(args.subject.toLowerCase(), {
      verdict: args.verdict,
      reportBlock: Number(args.atBlock),
      reportHash: args.reportHash,
      block,
      tx: l.transactionHash,
    });
    if (!this.last || block >= this.last.block) this.last = { block, tx: l.transactionHash };
  }
}
