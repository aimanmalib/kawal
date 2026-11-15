// The approvals an owner holds now (PRD 4.7): logs from the explorer → unique (token, spender) pairs →
// current values at one block → R01–R04 and age. Pairs whose value is now zero are counted, not listed.
// Each listed approval carries the revoke transaction the owner's wallet would sign; the page previews it
// through POST /v1/simulate before asking for a signature. Reports are cached per owner for `cacheSeconds`.
import { encodeFunctionData, type Address } from 'viem';
import type { Limits, Rules } from '../config.js';
import { erc20Abi, erc721Abi } from '../engine/abi.js';
import type { ContractInfo } from '../engine/explorer.js';
import { approvalWarnings } from '../rules/approval.js';
import type { Warning } from '../rules/types.js';
import { scanApprovalLogs, type ApprovalLog, type LogScanOptions } from './logs.js';
import type { ApprovalReader, Pair } from './reader.js';

export interface ApprovalItem {
  kind: 'erc20' | 'operator';
  token: string;
  symbol: string | null;
  decimals: number | null;
  spender: string;
  spenderName: string | null;
  /** ERC-20 allowance (decimal string); null for operators. */
  amount: string | null;
  unlimited: boolean;
  spenderHasCode: boolean | null;
  spenderVerified: boolean | null;
  /** Block and time of the latest approval log for this pair. */
  grantedBlock: number;
  grantedAt: number;
  ageSeconds: number;
  warnings: Warning[];
  revoke: { to: string; data: string };
}

export interface ApprovalsReport {
  owner: string;
  block: number;
  fromBlock: number;
  items: ApprovalItem[];
  /** Pairs found in the logs whose approval is now zero or off. */
  cleared: number;
  /** Pairs whose current value could not be read. */
  unreadable: number;
  /** The scan stopped early (explorer request budget or `maxPairs`); older or extra approvals may be missing. */
  truncated: boolean;
  checkedAt: number;
}

export interface ApprovalServiceOptions {
  rules: Rules;
  limits: Limits['approvals'];
  reader: ApprovalReader;
  logs: Omit<LogScanOptions, 'pageSize' | 'maxRequests'>;
  contracts: { get(address: string): Promise<ContractInfo | null> };
  now?: () => number;
}

const RANK = { info: 0, caution: 1, danger: 2 } as const;
const worst = (w: Warning[]) => w.reduce((m, x) => Math.max(m, RANK[x.level] + 1), 0);

export class ApprovalService {
  private readonly cache = new Map<string, ApprovalsReport>();
  private readonly running = new Map<string, Promise<ApprovalsReport>>();
  private readonly now: () => number;

  constructor(private readonly o: ApprovalServiceOptions) {
    this.now = o.now ?? Date.now;
  }

  list(owner: string): Promise<ApprovalsReport> {
    const key = owner.toLowerCase();
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.checkedAt < this.o.limits.cacheSeconds * 1000) return Promise.resolve(hit);
    let job = this.running.get(key);
    if (!job) {
      job = this.build(key).finally(() => this.running.delete(key));
      this.running.set(key, job);
    }
    return job;
  }

  private async build(owner: string): Promise<ApprovalsReport> {
    const { reader, limits, rules } = this.o;
    const head = await reader.head();
    const scan = await scanApprovalLogs(owner, limits.fromBlock, head.block, {
      ...this.o.logs,
      pageSize: limits.explorerPageSize,
      maxRequests: limits.maxExplorerRequests,
    });
    const latest = latestPerPair(scan.logs);
    const pairs = [...latest.values()].sort((a, b) => b.block - a.block).slice(0, limits.maxPairs);
    const erc20 = pairs.filter((p) => p.kind === 'erc20');
    const ops = pairs.filter((p) => p.kind === 'operator');
    const [amounts, approved] = await Promise.all([reader.allowances(owner, erc20, head.block), reader.operators(owner, ops, head.block)]);

    const live: { log: ApprovalLog; amount: bigint | null }[] = [];
    let cleared = 0;
    let unreadable = 0;
    erc20.forEach((log, i) => {
      const a = amounts[i];
      if (a === null || a === undefined) unreadable++;
      else if (a === 0n) cleared++;
      else live.push({ log, amount: a });
    });
    ops.forEach((log, i) => {
      const a = approved[i];
      if (a === null || a === undefined) unreadable++;
      else if (!a) cleared++;
      else live.push({ log, amount: null });
    });

    const spenders = [...new Set(live.map((l) => l.log.spender))];
    const tokens = [...new Set(live.map((l) => l.log.token))];
    const [codes, metas, infos] = await Promise.all([
      reader.hasCode(spenders, head.block),
      reader.tokens(tokens, head.block),
      Promise.all(spenders.map((s) => this.o.contracts.get(s))),
    ]);
    const code = new Map(spenders.map((s, i) => [s, codes[i] ?? null]));
    const info = new Map(spenders.map((s, i) => [s, infos[i] ?? null]));
    const meta = new Map(tokens.map((t, i) => [t, metas[i] ?? { symbol: null, decimals: null }]));

    const unlimitedMin = BigInt(rules.R01.unlimitedMin);
    const items = live.map(({ log, amount }): ApprovalItem => {
      const m = meta.get(log.token)!;
      const hasCode = code.get(log.spender) ?? null;
      const ci = info.get(log.spender) ?? null;
      const verified = hasCode === true && ci ? ci.verified : null;
      const params = { token: m.symbol ?? log.token, spender: ci?.name ?? log.spender, operator: ci?.name ?? log.spender };
      return {
        kind: log.kind,
        token: log.token,
        symbol: m.symbol,
        decimals: m.decimals,
        spender: log.spender,
        spenderName: ci?.name ?? null,
        amount: amount === null ? null : amount.toString(),
        unlimited: amount !== null && amount >= unlimitedMin,
        spenderHasCode: hasCode,
        spenderVerified: verified,
        grantedBlock: log.block,
        grantedAt: log.time,
        ageSeconds: log.time ? Math.max(0, head.time - log.time) : 0,
        warnings: approvalWarnings({ kind: log.kind, spender: log.spender, amount, spenderHasCode: hasCode, spenderVerified: verified }, rules, params),
        revoke: revokeTx(log),
      };
    });
    items.sort((a, b) => worst(b.warnings) - worst(a.warnings) || b.grantedBlock - a.grantedBlock);

    const report: ApprovalsReport = {
      owner,
      block: head.block,
      fromBlock: limits.fromBlock,
      items,
      cleared,
      unreadable,
      truncated: scan.truncated || latest.size > pairs.length,
      checkedAt: this.now(),
    };
    this.cache.set(owner, report);
    if (this.cache.size > this.o.limits.maxCachedOwners) this.cache.delete(this.cache.keys().next().value!);
    return report;
  }
}

function latestPerPair(logs: ApprovalLog[]): Map<string, ApprovalLog> {
  const out = new Map<string, ApprovalLog>();
  for (const l of logs) {
    const key = `${l.kind}:${l.token}:${l.spender}`;
    const prev = out.get(key);
    if (!prev || l.block > prev.block || (l.block === prev.block && l.logIndex > prev.logIndex)) out.set(key, l);
  }
  return out;
}

/** The transaction that sets this approval back to zero / off. */
export function revokeTx(p: Pair & { kind: 'erc20' | 'operator' }): { to: string; data: string } {
  const data =
    p.kind === 'erc20'
      ? encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [p.spender as Address, 0n] })
      : encodeFunctionData({ abi: erc721Abi, functionName: 'setApprovalForAll', args: [p.spender as Address, false] });
  return { to: p.token, data };
}
