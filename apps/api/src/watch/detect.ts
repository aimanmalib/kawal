// Alert detection from one block range (PRD 4.8), pure so it is tested from recorded logs:
// A1 a new approval granted by a watched address (flags R01–R04 added by the caller once spender facts are
// read) and A2 an outgoing transfer, native or token. Revokes (approval to 0 / approved = false) are not alerts.
import { toEventSelector, type Hex } from 'viem';
import { APPROVAL, APPROVAL_FOR_ALL } from '../approvals/logs.js';
import type { NewAlert } from './store.js';

export const TRANSFER = toEventSelector('Transfer(address,address,uint256)');
export const WATCH_TOPICS: Hex[] = [APPROVAL, APPROVAL_FOR_ALL, TRANSFER];

export interface RpcLog {
  address: string;
  topics: string[];
  data: string;
  blockNumber: string;
  transactionHash: string;
  logIndex: string;
}

export interface NativeTx {
  hash: string;
  from: string;
  to: string | null;
  value: string;
  blockNumber: string;
}

/** An A1 candidate before spender facts are known. */
export interface ApprovalAlert {
  kind: 'erc20' | 'operator';
  owner: string;
  token: string;
  spender: string;
  amount: bigint | null;
  block: number;
  tx: string;
  key: string;
}

const topicAddress = (t: string | undefined) => (t && /^0x0{24}[0-9a-fA-F]{40}$/.test(t) ? '0x' + t.slice(26).toLowerCase() : null);
const word = (data: string) => (/^0x[0-9a-fA-F]{64}/.test(data) ? BigInt(data.slice(0, 66)) : null);

export function padTopic(address: string): Hex {
  return ('0x' + address.slice(2).toLowerCase().padStart(64, '0')) as Hex;
}

export interface Detected {
  approvals: ApprovalAlert[];
  transfers: NewAlert[];
}

/** Splits logs and native transactions into A1 candidates and A2 alerts for the watched addresses. */
export function detect(logs: RpcLog[], txs: NativeTx[], watched: Map<string, string[]>): Detected {
  const approvals: ApprovalAlert[] = [];
  const transfers: NewAlert[] = [];
  for (const log of logs) {
    const owner = topicAddress(log.topics[1]);
    if (!owner || !watched.has(owner)) continue;
    const block = Number(BigInt(log.blockNumber));
    const key = String(Number(BigInt(log.logIndex)));
    const token = log.address.toLowerCase();
    const second = topicAddress(log.topics[2]);
    if (!second) continue;
    const topic0 = log.topics[0];
    if (topic0 === APPROVAL && log.topics.length === 3) {
      const amount = word(log.data);
      if (amount !== null && amount > 0n) approvals.push({ kind: 'erc20', owner, token, spender: second, amount, block, tx: log.transactionHash, key });
    } else if (topic0 === APPROVAL_FOR_ALL && log.topics.length === 3) {
      if (word(log.data) === 1n) approvals.push({ kind: 'operator', owner, token, spender: second, amount: null, block, tx: log.transactionHash, key });
    } else if (topic0 === TRANSFER && (log.topics.length === 3 || log.topics.length === 4)) {
      const nft = log.topics.length === 4;
      const amount = nft ? BigInt(log.topics[3]!) : word(log.data);
      if (amount === null || (!nft && amount === 0n)) continue;
      for (const subId of watched.get(owner)!) {
        transfers.push({
          subId, code: 'A2', block, tx: log.transactionHash, key,
          params: { from: owner, to: second, token, amount: nft ? null : amount.toString(), tokenId: nft ? amount.toString() : null },
        });
      }
    }
  }
  for (const tx of txs) {
    const from = tx.from.toLowerCase();
    const value = BigInt(tx.value);
    if (!watched.has(from) || value === 0n) continue;
    for (const subId of watched.get(from)!) {
      transfers.push({
        subId, code: 'A2', block: Number(BigInt(tx.blockNumber)), tx: tx.hash, key: 'native',
        params: { from, to: tx.to?.toLowerCase() ?? null, token: null, amount: value.toString(), tokenId: null },
      });
    }
  }
  return { approvals, transfers };
}
