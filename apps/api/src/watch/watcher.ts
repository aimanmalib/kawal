// The kawal-watch loop (PRD 4.8). Each tick reads the blocks after the stored cursor (at most
// `maxBlocksPerTick`): eth_getLogs for Approval / ApprovalForAll / Transfer with the watched addresses as
// topic 1, and the full blocks for native transfers. The cursor only moves after the alerts are stored, so
// a failed tick is read again. A first run starts at the current block; there is no backfill.
import { approvalWarnings } from '../rules/approval.js';
import type { Rules, Limits, Mainnet } from '../config.js';
import type { Chain } from '../engine/chain.js';
import type { ContractInfo } from '../engine/explorer.js';
import { mapLimited } from '../engine/map-limited.js';
import { detect, padTopic, WATCH_TOPICS, type NativeTx, type RpcLog } from './detect.js';
import { lendAlerts, marketAlerts, readMarket } from './market.js';
import { lendReport } from '../lend/health.js';
import { readLend } from '../lend/reader.js';
import type { NewAlert, WatchStore } from './store.js';
import type { VerdictLog } from './verdicts.js';
import { holdingAlerts } from './holdings.js';
import { deliver, type Poster } from './webhook.js';

export interface WatcherDeps {
  chain: Chain;
  store: WatchStore;
  mainnet: Mainnet;
  rules: Rules;
  limits: Limits['watch'];
  lend: Limits['lend'];
  contracts: { get(address: string): Promise<ContractInfo | null> };
  post: Poster;
  /** Token verdict history written by the API; without it A4 is off. */
  verdicts?: Pick<VerdictLog, 'changesAfter' | 'lastSeq'>;
  now?: () => number;
}

const hex = (n: number) => '0x' + n.toString(16);
const LEVELS = ['info', 'caution', 'danger'] as const;

export class Watcher {
  private readonly now: () => number;

  constructor(private readonly d: WatcherDeps) {
    this.now = d.now ?? Date.now;
  }

  /** Reads the next block range; returns the last block read (null when there was nothing new). */
  async tick(): Promise<number | null> {
    const { chain, store, limits } = this.d;
    const latest = Number(BigInt(await chain.call<string>('eth_blockNumber', [])));
    const saved = store.getState('cursor');
    if (saved === null) {
      store.setState('cursor', String(latest));
      return null;
    }
    const from = Number(saved) + 1;
    const to = Math.min(latest, from + limits.maxBlocksPerTick - 1);
    if (from > to) return null;
    const watched = store.watched();
    if (watched.size > 0) {
      const logs = await this.logs([...watched.keys()], from, to);
      const txs = await this.nativeTxs(watched, from, to);
      const found = detect(logs, txs, watched);
      store.addAlerts([...(await this.approvalAlerts(found.approvals, watched)), ...found.transfers]);
    }
    store.setState('cursor', String(to));
    return to;
  }

  private async logs(addresses: string[], from: number, to: number): Promise<RpcLog[]> {
    const out: RpcLog[] = [];
    for (let i = 0; i < addresses.length; i += this.d.limits.addressesPerLogFilter) {
      const topic1 = addresses.slice(i, i + this.d.limits.addressesPerLogFilter).map(padTopic);
      out.push(...(await this.d.chain.call<RpcLog[]>('eth_getLogs', [{ fromBlock: hex(from), toBlock: hex(to), topics: [WATCH_TOPICS, topic1] }])));
    }
    return out;
  }

  private async nativeTxs(watched: Map<string, string[]>, from: number, to: number): Promise<NativeTx[]> {
    const numbers = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const blocks = await mapLimited(numbers, this.d.limits.blockReadConcurrency, (n) =>
      this.d.chain.call<{ transactions: NativeTx[] } | null>('eth_getBlockByNumber', [hex(n), true]),
    );
    return blocks.flatMap((b) => (b?.transactions ?? []).filter((tx) => typeof tx === 'object' && watched.has(tx.from.toLowerCase())));
  }

  /** A1 with the R01–R04 flags: spender code read at the latest block, verification from the explorer cache. */
  private async approvalAlerts(found: ReturnType<typeof detect>['approvals'], watched: Map<string, string[]>): Promise<NewAlert[]> {
    const facts = new Map<string, { code: boolean | null; verified: boolean | null }>();
    for (const spender of new Set(found.map((a) => a.spender))) {
      const code = await this.d.chain.call<string>('eth_getCode', [spender, 'latest']).then((c) => c !== '0x', () => null);
      const verified = code ? await this.d.contracts.get(spender).then((i) => i?.verified ?? null, () => null) : null;
      facts.set(spender, { code, verified });
    }
    return found.flatMap((a) => {
      const f = facts.get(a.spender)!;
      const warnings = approvalWarnings({ kind: a.kind, spender: a.spender, amount: a.amount, spenderHasCode: f.code, spenderVerified: f.verified }, this.d.rules, {});
      const level = warnings.reduce((m, w) => Math.max(m, LEVELS.indexOf(w.level)), 0);
      return watched.get(a.owner)!.map((subId) => ({
        subId, code: 'A1', block: a.block, tx: a.tx, key: a.key,
        params: {
          owner: a.owner, token: a.token, spender: a.spender, kind: a.kind, amount: a.amount?.toString() ?? null,
          flags: warnings.map((w) => w.id).join(','), level: warnings.length ? LEVELS[level]! : 'info',
        },
      }));
    });
  }

  /** A5/A6 for the global feed, then A3 and A4 for watched addresses. */
  async market(): Promise<number> {
    const latest = Number(BigInt(await this.d.chain.call<string>('eth_blockNumber', [])));
    const reading = await readMarket(this.d.chain, this.d.mainnet, this.d.limits, latest, Math.floor(this.now() / 1000));
    const store = this.d.store;
    const state = { get: (n: string) => store.getState(`market:${n}`), set: (n: string, v: string) => store.setState(`market:${n}`, v) };
    const lend = await this.lendCheck(latest, state);
    const held = this.d.verdicts ? await holdingAlerts({ ...this.d, verdicts: this.d.verdicts, watched: store.watched() }, latest, state) : [];
    return store.addAlerts([...marketAlerts(reading, this.d.limits, state), ...lend, ...held]);
  }

  /**
   * A3 (PRD 4.8): QIELend health under `lendHealthMin` or a shortfall. Idle addresses cost one call; a rotating
   * offset spreads at most `lendAccountsPerCheck` addresses per check. An address that cannot be read keeps its state.
   */
  private async lendCheck(block: number, state: { get(n: string): string | null; set(n: string, v: string): void }): Promise<NewAlert[]> {
    const watched = this.d.store.watched();
    const all = [...watched.keys()].sort();
    if (all.length === 0) return [];
    const per = this.d.limits.lendAccountsPerCheck;
    const start = Number(state.get('A3:offset') ?? '0') % all.length;
    const batch = all.length <= per ? all : [...all, ...all].slice(start, start + per);
    state.set('A3:offset', String((start + batch.length) % all.length));
    const reports = await mapLimited(batch, this.d.lend.readConcurrency, (a) =>
      readLend(this.d.chain, this.d.mainnet, a, block, 1, true).then((raw) => lendReport(raw, this.d.lend.qieToken), () => null),
    );
    return lendAlerts(reports.filter((r) => r !== null), watched, this.d.limits, state);
  }

  /** Sends due webhooks; returns how many were delivered. */
  async deliverDue(batch = 20): Promise<number> {
    const { store, limits } = this.d;
    let delivered = 0;
    for (const d of store.dueDeliveries(batch)) {
      const alert = store.alert(d.seq);
      if (!alert) {
        store.attempted(d.seq, d.subId, false, null);
        continue;
      }
      const body = JSON.stringify({ subscription: d.subId, id: alert.seq, code: alert.code, block: alert.block, tx: alert.tx, params: alert.params });
      const ok = await deliver(this.d.post, d.url, d.secret, body, limits.webhook.timeoutMs, this.now());
      const wait = limits.webhook.retryAfterMs[d.attempts];
      const retryAt = !ok && d.attempts + 1 < limits.webhook.attempts && wait !== undefined ? this.now() + wait : null;
      store.attempted(d.seq, d.subId, ok, retryAt);
      if (ok) delivered++;
    }
    return delivered;
  }
}
