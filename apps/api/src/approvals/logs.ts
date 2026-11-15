// Approval and ApprovalForAll logs granted by one owner, read from the explorer's getLogs (PRD 4.7). The
// explorer answers at most `pageSize` rows; a full page means rows may be missing, so the block window is
// split in two and both halves are asked again. ERC-721 single-token approvals (tokenId in topic 3) are left
// out: they are cleared by any transfer of that token and cannot be revoked by `approve(spender, 0)`.
import { toEventSelector, type Hex } from 'viem';
import type { Fetcher } from '../engine/explorer.js';

export const APPROVAL = toEventSelector('Approval(address,address,uint256)');
export const APPROVAL_FOR_ALL = toEventSelector('ApprovalForAll(address,address,bool)');

export interface ApprovalLog {
  kind: 'erc20' | 'operator';
  token: string;
  spender: string;
  block: number;
  time: number;
  logIndex: number;
}

export interface LogScan {
  logs: ApprovalLog[];
  requests: number;
  /** True when the request budget ran out before every window was read. */
  truncated: boolean;
}

export interface LogScanOptions {
  api: string;
  fetcher: Fetcher;
  timeoutMs: number;
  pageSize: number;
  maxRequests: number;
}

interface RawLog {
  address?: unknown;
  topics?: unknown;
  blockNumber?: unknown;
  timeStamp?: unknown;
  logIndex?: unknown;
}

const topicAddress = (t: unknown) => (typeof t === 'string' && /^0x0{24}[0-9a-fA-F]{40}$/.test(t) ? '0x' + t.slice(26).toLowerCase() : null);
const hexNumber = (v: unknown) => (typeof v === 'string' && /^0x[0-9a-fA-F]+$/.test(v) ? parseInt(v, 16) : NaN);

export function parseLog(raw: RawLog): ApprovalLog | null {
  if (!Array.isArray(raw.topics) || typeof raw.address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(raw.address)) return null;
  const topics = raw.topics.filter((t): t is string => typeof t === 'string');
  const kind = topics[0] === APPROVAL ? 'erc20' : topics[0] === APPROVAL_FOR_ALL ? 'operator' : null;
  const spender = topicAddress(topics[2]);
  const block = hexNumber(raw.blockNumber);
  if (!kind || !spender || Number.isNaN(block)) return null;
  if (kind === 'erc20' && topics.length !== 3) return null; // ERC-721 Approval indexes tokenId as a 4th topic
  const time = hexNumber(raw.timeStamp);
  const logIndex = hexNumber(raw.logIndex);
  return { kind, token: raw.address.toLowerCase(), spender, block, time: Number.isNaN(time) ? 0 : time, logIndex: Number.isNaN(logIndex) ? 0 : logIndex };
}

export async function scanApprovalLogs(owner: string, fromBlock: number, toBlock: number, opts: LogScanOptions): Promise<LogScan> {
  const topic1 = ('0x' + owner.slice(2).toLowerCase().padStart(64, '0')) as Hex;
  const out: ApprovalLog[] = [];
  let requests = 0;
  let truncated = false;
  // Depth first, oldest window first, so a truncated scan keeps the oldest approvals it reached.
  const stack: [Hex, number, number][] = [APPROVAL_FOR_ALL, APPROVAL].flatMap((t) => [[t, fromBlock, toBlock] as [Hex, number, number]]);
  while (stack.length) {
    const [topic0, from, to] = stack.pop()!;
    if (requests >= opts.maxRequests) {
      truncated = true;
      break;
    }
    requests++;
    const url = `${opts.api}?module=logs&action=getLogs&fromBlock=${from}&toBlock=${to}&topic0=${topic0}&topic1=${topic1}&topic0_1_opr=and`;
    const { status, body } = await opts.fetcher(url, opts.timeoutMs);
    const result = (body as { result?: unknown } | null)?.result;
    if (status !== 200) throw new ExplorerLogsError(`getLogs: HTTP ${status}`);
    // "No logs found" comes back as status "0" with an empty (or null) result.
    const rows = Array.isArray(result) ? (result as RawLog[]) : [];
    if (rows.length >= opts.pageSize && to === from) truncated = true;
    if (rows.length >= opts.pageSize && to > from) {
      const mid = Math.floor((from + to) / 2);
      stack.push([topic0, mid + 1, to], [topic0, from, mid]);
      continue;
    }
    for (const r of rows) {
      const log = parseLog(r);
      if (log) out.push(log);
    }
  }
  return { logs: out, requests, truncated };
}

export class ExplorerLogsError extends Error {
  override name = 'ExplorerLogsError';
}
