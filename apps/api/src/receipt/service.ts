// A transaction that already happened (PRD 3.1 module 12): the mined receipt read from QIE mainnet, its call and
// logs decoded with the same ABIs a preview uses, and the token movements its Transfer and Approval events
// record. Nothing is re-executed and nothing is stored beyond a short in-memory cache of mined answers.
import { maxUint256 } from 'viem';
import type { Mainnet } from '../config.js';
import { erc20Abi } from '../engine/abi.js';
import type { Chain, BlockTag } from '../engine/chain.js';
import { decodeCall, decodeLog, type RawLog } from '../engine/decode.js';
import type { ContractInfo } from '../engine/explorer.js';
import type { EventEntry } from '../engine/preview.js';
import { knownNames } from '../engine/simulate.js';

export interface TxLookupLimits {
  cacheSeconds: number;
  maxCached: number;
  /** Logs decoded and listed; the rest are counted in `eventsOmitted`. */
  maxLogs: number;
  /** Distinct tokens whose symbol and decimals are read. */
  maxTokenReads: number;
  /** Distinct contracts whose verified ABI is asked of the explorer. */
  maxExplorerLookups: number;
}

export interface TokenMove {
  token: string;
  symbol: string | null;
  decimals: number | null;
  from: string;
  to: string;
  amount: string;
}

export interface ApprovalSet {
  token: string;
  symbol: string | null;
  decimals: number | null;
  owner: string;
  spender: string;
  amount: string;
  unlimited: boolean;
}

export interface TxRecord {
  hash: string;
  chainId: number;
  status: 'success' | 'reverted' | 'pending';
  block: number | null;
  from: string;
  to: string | null;
  contractCreated: string | null;
  nonce: number;
  value: string;
  gasUsed: string | null;
  gasPrice: string | null;
  fee: string | null;
  call: { name: string; args: unknown[] } | null;
  selector: string | null;
  transfers: TokenMove[];
  approvals: ApprovalSet[];
  events: EventEntry[];
  eventsOmitted: number;
  contracts: Record<string, { verified: boolean | null; name: string | null }>;
  names: Record<string, string>;
}

interface RpcTx {
  hash: string;
  from: string;
  to: string | null;
  nonce: string;
  value: string;
  input: string;
  blockNumber: string | null;
  gasPrice?: string;
}
interface RpcReceipt {
  status?: string;
  blockNumber: string;
  gasUsed: string;
  effectiveGasPrice?: string;
  contractAddress?: string | null;
  logs: RawLog[];
}

export interface TxLookupOptions {
  chain: Pick<Chain, 'call' | 'read'>;
  mainnet: Mainnet;
  limits: TxLookupLimits;
  contracts: { get(address: string): Promise<ContractInfo | null> };
  now?: () => number;
}

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const APPROVAL = '0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925';
const lc = (a: string) => a.toLowerCase();
const topicAddress = (t: string) => '0x' + t.slice(-40).toLowerCase();

export class TxLookupService {
  private readonly cache = new Map<string, { at: number; record: TxRecord }>();
  private readonly now: () => number;

  constructor(private readonly o: TxLookupOptions) {
    this.now = o.now ?? Date.now;
  }

  /** null = the node does not know the hash. A pending transaction is answered but not cached. */
  async get(hash: string): Promise<TxRecord | null> {
    const key = lc(hash);
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < this.o.limits.cacheSeconds * 1000) return hit.record;
    const tx = await this.o.chain.call<RpcTx | null>('eth_getTransactionByHash', [key]);
    if (!tx) return null;
    const receipt = tx.blockNumber ? await this.o.chain.call<RpcReceipt | null>('eth_getTransactionReceipt', [key]) : null;
    const record = await this.build(tx, receipt);
    if (record.status !== 'pending') this.remember(key, record);
    return record;
  }

  private async build(tx: RpcTx, receipt: RpcReceipt | null): Promise<TxRecord> {
    const { limits } = this.o;
    const logs = receipt?.logs ?? [];
    const kept = logs.slice(0, limits.maxLogs);
    const touched = unique([tx.to, ...kept.map((l) => l.address)].filter((a): a is string => !!a).map(lc));
    const contracts: TxRecord['contracts'] = {};
    const abis = new Map<string, ContractInfo['abi']>();
    for (const a of touched.slice(0, limits.maxExplorerLookups)) {
      const info = await this.o.contracts.get(a).catch(() => null);
      contracts[a] = { verified: info ? info.verified : null, name: info?.name ?? null };
      abis.set(a, info?.abi ?? null);
    }

    const events: EventEntry[] = kept.map((l) => {
      const d = decodeLog(l, abis.get(lc(l.address)));
      return d ? { address: lc(l.address), name: d.name, args: d.args } : { address: lc(l.address), name: null, args: null, topics: l.topics, data: l.data };
    });

    // ERC-20 movements: Transfer/Approval with the amount in data (ERC-721 indexes the id as a fourth topic).
    const fungible = (l: RawLog, topic: string) => l.topics[0] === topic && l.topics.length === 3 && l.data.length === 66;
    const tag: BlockTag = receipt ? (receipt.blockNumber as BlockTag) : 'latest';
    const tokenIds = unique(kept.filter((l) => fungible(l, TRANSFER) || fungible(l, APPROVAL)).map((l) => lc(l.address)));
    const meta = new Map<string, { symbol: string | null; decimals: number | null }>();
    for (const t of tokenIds.slice(0, limits.maxTokenReads)) meta.set(t, await this.tokenMeta(t, tag));
    const info = (t: string) => meta.get(t) ?? { symbol: null, decimals: null };
    const transfers: TokenMove[] = kept
      .filter((l) => fungible(l, TRANSFER))
      .map((l) => ({ token: lc(l.address), ...info(lc(l.address)), from: topicAddress(l.topics[1]!), to: topicAddress(l.topics[2]!), amount: BigInt(l.data).toString() }));
    const approvals: ApprovalSet[] = kept
      .filter((l) => fungible(l, APPROVAL))
      .map((l) => {
        const amount = BigInt(l.data);
        return { token: lc(l.address), ...info(lc(l.address)), owner: topicAddress(l.topics[1]!), spender: topicAddress(l.topics[2]!), amount: amount.toString(), unlimited: amount === maxUint256 };
      });

    const gasPrice = receipt?.effectiveGasPrice ?? tx.gasPrice ?? null;
    const gasUsed = receipt ? BigInt(receipt.gasUsed) : null;
    const to = tx.to ? lc(tx.to) : null;
    const names = knownNames(this.o.mainnet);
    for (const [t, m] of meta) if (m.symbol && !names[t]) names[t] = m.symbol;
    return {
      hash: lc(tx.hash),
      chainId: this.o.mainnet.chainId,
      status: !receipt ? 'pending' : receipt.status === '0x0' ? 'reverted' : 'success',
      block: receipt ? Number(BigInt(receipt.blockNumber)) : null,
      from: lc(tx.from),
      to,
      contractCreated: receipt?.contractAddress ? lc(receipt.contractAddress) : null,
      nonce: Number(BigInt(tx.nonce)),
      value: BigInt(tx.value).toString(),
      gasUsed: gasUsed === null ? null : gasUsed.toString(),
      gasPrice: gasPrice === null ? null : BigInt(gasPrice).toString(),
      fee: gasUsed === null || gasPrice === null ? null : (gasUsed * BigInt(gasPrice)).toString(),
      call: to ? decodeCall(tx.input, abis.get(to)) : null,
      selector: to && tx.input.length >= 10 ? tx.input.slice(0, 10) : null,
      transfers,
      approvals,
      events,
      eventsOmitted: logs.length - kept.length,
      contracts,
      names,
    };
  }

  private async tokenMeta(token: string, tag: BlockTag): Promise<{ symbol: string | null; decimals: number | null }> {
    const [symbol, decimals] = await Promise.all([
      this.o.chain.read<string>(token, erc20Abi, 'symbol', [], tag),
      this.o.chain.read<number>(token, erc20Abi, 'decimals', [], tag),
    ]);
    return { symbol: typeof symbol === 'string' ? symbol : null, decimals: typeof decimals === 'number' ? decimals : null };
  }

  private remember(key: string, record: TxRecord): void {
    const now = this.now();
    for (const [k, v] of this.cache) if (now - v.at >= this.o.limits.cacheSeconds * 1000) this.cache.delete(k);
    while (this.cache.size >= this.o.limits.maxCached) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, { at: now, record });
  }
}

function unique<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}
