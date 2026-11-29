// The preview itself (PRD 4.4): on a fork reset to block N, impersonate `from`, send the transaction,
// read the receipt and call trace, then compare balances at N with balances after. `from` is never funded
// unless the caller asks (`assumeFunded`), so a sender short of gas is reported as it would happen.
import { toHex, type Abi, type Hex } from 'viem';
import type { Mainnet, Rules } from '../config.js';
import { evaluate } from '../rules/evaluate.js';
import { gatherFacts, type ContractSource } from '../rules/facts.js';
import type { ContractInfo } from './explorer.js';
import { emptyFacts } from '../rules/types.js';
import { erc20Abi } from './abi.js';
import { Chain } from './chain.js';
import { decodeCall, decodeLog, decodeRevert, type RawLog } from './decode.js';
import type { ForkLease } from './pool.js';
import type {
  ApprovalChange,
  CallFrame,
  EventEntry,
  NativeChange,
  NftChange,
  Preview,
  SimulateRequest,
  TokenChange,
} from './preview.js';
import { RpcError, type RpcCall } from './rpc.js';
import { priceTokens } from './usd.js';

export interface EngineOptions {
  mainnet: Mainnet;
  rpc: RpcCall;
  rpcTimeoutMs: number;
  /** Gas limit used when estimation fails, so a reverting transaction still runs and can be traced. */
  fallbackGas: bigint;
  /** Wei added to `from` when `assumeFunded` is set. */
  assumeFundedWei: bigint;
  maxExplorerLookups: number;
  maxNativeRows: number;
  /** anvil mines after eth_sendTransaction returns; the receipt is polled until it exists. */
  receiptPollMs: number;
  receiptWaitMs: number;
  sleep?: (ms: number) => Promise<void>;
  contracts?: ContractSource;
  rules: Rules;
  nowSeconds?: () => number;
  /** R12 facts for the tokens a preview touched, from token checks already cached (never starts one). */
  sellChecks?: (tokens: string[]) => { token: string; sellable: boolean; reason: string | null }[];
}

interface TraceFrame {
  type: string;
  from: string;
  to?: string;
  value?: string;
  gasUsed?: string;
  input?: string;
  output?: string;
  error?: string;
  revertReason?: string;
  calls?: TraceFrame[];
}

export interface Receipt {
  status: string;
  blockNumber?: string;
  gasUsed: string;
  effectiveGasPrice?: string;
  logs: RawLog[];
}

const UNLIMITED = 2n ** 255n;
const lc = (a: string) => a.toLowerCase();

export async function simulateOnFork(lease: ForkLease, req: SimulateRequest, o: EngineOptions): Promise<Preview> {
  const chain = new Chain(lease.url, o.rpc, o.rpcTimeoutMs);
  const tagN = toHex(lease.block);
  const from = lc(req.from);
  const to = req.to ? lc(req.to) : null;
  const now = o.nowSeconds?.() ?? Math.floor(Date.now() / 1000);

  const fromBefore = await chain.balance(from, tagN);
  const funding = req.assumeFunded ? o.assumeFundedWei : 0n;
  if (funding > 0n) await chain.call('anvil_setBalance', [from, toHex(fromBefore + funding)]);
  await chain.call('anvil_impersonateAccount', [from]);

  const tx: Record<string, string> = { from, data: req.data, value: toHex(req.value) };
  if (to) tx.to = to;
  tx.gas = toHex(req.gas ?? (await estimateOrFallback(chain, tx, o.fallbackGas)));

  const base = emptyPreview(o.mainnet, lease.block, from, to, req.assumeFunded);
  let hash: string;
  try {
    hash = await chain.call<string>('eth_sendTransaction', [tx]);
  } catch (err) {
    // Rejected before execution (for example insufficient funds for gas + value): report it as it is.
    if (!(err instanceof RpcError)) throw err;
    const rejected = { ...base, success: false, revertReason: rejectReason(err.message, req.assumeFunded), gasUsed: '0' };
    return { ...rejected, warnings: evaluate(rejected, emptyFacts(now, req.value), o.rules, o.mainnet.qiedex.router) };
  }

  const receipt = await waitForReceipt(chain, hash, o);
  // Logs come from the receipt, so the call tree needs no tracerConfig.
  const trace = await chain.call<TraceFrame>('debug_traceTransaction', [hash, { tracer: 'callTracer' }]);
  const success = receipt.status === '0x1';
  const gasUsed = BigInt(receipt.gasUsed);
  const gasPrice = BigInt(receipt.effectiveGasPrice ?? '0x0');

  const touched = touchedContracts(trace, receipt.logs).slice(0, o.maxExplorerLookups);
  const infos = await lookupContracts(touched, o.contracts);
  const abiOf = (a: string | undefined) => (a ? (infos[lc(a)]?.abi ?? null) : null);

  const calls = flatten(trace, abiOf);
  const events = receipt.logs.map((l) => toEvent(l, abiOf(l.address)));
  const revertReason = success ? null : (decodeRevert(trace.output, abiOf(trace.to)) ?? trace.error ?? 'reverted');

  const tokens = await tokenChanges(chain, from, receipt.logs, events, tagN);
  const nfts = nftChanges(from, events);
  const approvals = await approvalChanges(chain, from, events, tagN, infos, o.contracts);
  const native = await nativeChanges(chain, from, fromBefore, funding, gasUsed * gasPrice, trace, tagN, o.maxNativeRows);
  const usd = await priceTokens(chain, o.mainnet, tokens.map((t) => ({ address: t.token, decimals: t.decimals })), tagN, now);

  for (const t of tokens) if (t.symbol) base.names[t.token] ??= t.symbol;
  for (const [a, i] of Object.entries(infos)) if (i?.name) base.names[a] ??= i.name;
  const contracts = Object.fromEntries(
    touched.map((a) => [a, { verified: infos[a]?.verified ?? null, name: infos[a]?.name ?? null }]),
  );

  const preview: Preview = {
    ...base,
    success,
    revertReason,
    gasUsed: gasUsed.toString(),
    gasPrice: gasPrice.toString(),
    native,
    tokens,
    nfts,
    approvals,
    calls,
    events,
    usd,
    contracts,
  };
  const facts = await gatherFacts(chain, preview, req.value, o.mainnet, o.rules, tagN, now, o.contracts);
  const checks = o.sellChecks?.(tokens.map((t) => t.token));
  if (checks?.length) facts.sellChecks = checks;
  return { ...preview, warnings: evaluate(preview, facts, o.rules, o.mainnet.qiedex.router) };
}

/** The node's refusal to take the transaction; a sender with no QIE for gas gets a reason that says how to look anyway. */
export function rejectReason(message: string, assumeFunded: boolean): string {
  const reason = message.replace(/^eth_sendTransaction:\s*/, '');
  if (assumeFunded || !/insufficient funds/i.test(reason)) return reason;
  return `${reason}: the sender has no QIE to pay for gas, so it fails as sent. Preview again with assumeFunded to see what it would do once funded`;
}

export function emptyPreview(mainnet: Mainnet, block: bigint, from: string, to: string | null, assumeFunded: boolean): Preview {
  return {
    mode: 'fork',
    chainId: mainnet.chainId,
    block: Number(block),
    from,
    to,
    assumeFunded,
    success: false,
    revertReason: null,
    gasUsed: null,
    gasPrice: null,
    native: [],
    tokens: [],
    nfts: [],
    approvals: [],
    calls: [],
    events: [],
    warnings: [],
    names: knownNames(mainnet),
    usd: { qie: null, tokens: {} },
    contracts: {},
  };
}

/** Labels for addresses named in config/mainnet.json. Display only. */
export function knownNames(m: Mainnet): Record<string, string> {
  const names: Record<string, string> = {};
  for (const t of Object.values(m.tokens)) names[lc(t.address)] = t.symbol;
  names[lc(m.qiedex.router)] = 'QIEDEX router';
  names[lc(m.qiedex.factory)] = 'QIEDEX factory';
  for (const [k, a] of Object.entries(m.qiedex.pairs)) names[lc(a)] = `QIEDEX pair ${k}`;
  for (const [s, a] of Object.entries(m.oracle.feeds)) names[lc(a)] = `QIE Oracle ${s}/USD`;
  names[lc(m.lend.comptroller)] = 'QIELend Comptroller';
  for (const [k, v] of Object.entries(m.lend.markets)) names[lc(v.market)] = `QIELend ${k} market`;
  for (const [k, a] of Object.entries(m.kawal)) if (typeof a === 'string') names[lc(a)] = `Kawal ${k}`;
  return names;
}

export async function waitForReceipt(
  chain: Chain,
  hash: string,
  o: Pick<EngineOptions, 'sleep' | 'receiptWaitMs' | 'receiptPollMs'>,
): Promise<Receipt> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deadline = Date.now() + o.receiptWaitMs;
  for (;;) {
    const r = await chain.call<Receipt | null>('eth_getTransactionReceipt', [hash]);
    if (r) return r;
    if (Date.now() >= deadline) throw new Error(`no receipt for ${hash} after ${o.receiptWaitMs} ms`);
    await sleep(o.receiptPollMs);
  }
}

async function estimateOrFallback(chain: Chain, tx: Record<string, string>, fallback: bigint): Promise<bigint> {
  try {
    const est = BigInt(await chain.call<string>('eth_estimateGas', [tx]));
    return est + est / 5n; // 20% headroom, as wallets add
  } catch (err) {
    if (err instanceof RpcError) return fallback;
    throw err;
  }
}

function touchedContracts(trace: TraceFrame, logs: RawLog[]): string[] {
  const seen = new Set<string>();
  const walk = (f: TraceFrame) => {
    if (f.to && f.input && f.input !== '0x') seen.add(lc(f.to));
    f.calls?.forEach(walk);
  };
  walk(trace);
  for (const l of logs) seen.add(lc(l.address));
  return [...seen];
}

async function lookupContracts(addresses: string[], source: ContractSource | undefined) {
  const out: Record<string, ContractInfo | null> = {};
  if (!source) return out;
  const infos = await Promise.all(addresses.map((a) => source.get(a).catch(() => null)));
  addresses.forEach((a, i) => (out[a] = infos[i] ?? null));
  return out;
}

function flatten(root: TraceFrame, abiOf: (a: string | undefined) => Abi | null): CallFrame[] {
  const out: CallFrame[] = [];
  const walk = (f: TraceFrame, depth: number) => {
    const input = f.input ?? '0x';
    out.push({
      depth,
      type: f.type,
      from: lc(f.from),
      to: f.to ? lc(f.to) : null,
      value: BigInt(f.value ?? '0x0').toString(),
      gasUsed: BigInt(f.gasUsed ?? '0x0').toString(),
      selector: input.length >= 10 ? input.slice(0, 10) : null,
      function: decodeCall(input, abiOf(f.to))?.name ?? null,
      error: f.error ? (f.revertReason ?? f.error) : null,
    });
    f.calls?.forEach((c) => walk(c, depth + 1));
  };
  walk(root, 0);
  return out;
}

function toEvent(log: RawLog, abi: Abi | null): EventEntry {
  const d = decodeLog(log, abi);
  if (d) return { address: lc(log.address), name: d.name, args: d.args };
  return { address: lc(log.address), name: null, args: null, topics: log.topics, data: log.data };
}

async function tokenChanges(chain: Chain, from: string, logs: RawLog[], events: EventEntry[], tagN: Hex) {
  const logDelta = new Map<string, bigint>();
  events.forEach((e, i) => {
    if (e.name !== 'Transfer' || !e.args || logs[i]!.topics.length !== 3) return;
    const value = BigInt(String(e.args.value));
    const src = lc(String(e.args.from));
    const dst = lc(String(e.args.to));
    if (src !== from && dst !== from) return;
    const d = (dst === from ? value : 0n) - (src === from ? value : 0n);
    logDelta.set(e.address, (logDelta.get(e.address) ?? 0n) + d);
  });
  const rows = await Promise.all(
    [...logDelta.entries()].map(async ([token, ld]): Promise<TokenChange> => {
      const [before, after, decimals, symbol] = await Promise.all([
        chain.read<bigint>(token, erc20Abi, 'balanceOf', [from], tagN),
        chain.read<bigint>(token, erc20Abi, 'balanceOf', [from], 'latest'),
        chain.read<number>(token, erc20Abi, 'decimals', [], tagN),
        chain.read<string>(token, erc20Abi, 'symbol', [], tagN),
      ]);
      const delta = (after ?? 0n) - (before ?? 0n);
      return {
        token,
        symbol,
        decimals,
        before: (before ?? 0n).toString(),
        after: (after ?? 0n).toString(),
        delta: delta.toString(),
        logDelta: ld.toString(),
        difference: (delta - ld).toString(),
      };
    }),
  );
  return rows.sort((a, b) => a.token.localeCompare(b.token));
}

function nftChanges(from: string, events: EventEntry[]): NftChange[] {
  const out: NftChange[] = [];
  for (const e of events) {
    if (e.name !== 'Transfer' || !e.args || e.args.tokenId === undefined) continue;
    const src = lc(String(e.args.from));
    const dst = lc(String(e.args.to));
    if (dst === from) out.push({ token: e.address, tokenId: String(e.args.tokenId), direction: 'in' });
    else if (src === from) out.push({ token: e.address, tokenId: String(e.args.tokenId), direction: 'out' });
  }
  return out;
}

async function approvalChanges(
  chain: Chain,
  from: string,
  events: EventEntry[],
  tagN: Hex,
  infos: Record<string, ContractInfo | null>,
  source: ContractSource | undefined,
): Promise<ApprovalChange[]> {
  const raw: Omit<ApprovalChange, 'spenderHasCode' | 'spenderVerified'>[] = [];
  for (const e of events) {
    if (!e.args || lc(String(e.args.owner ?? '')) !== from) continue;
    if (e.name === 'Approval' && e.args.value !== undefined) {
      const amount = BigInt(String(e.args.value));
      raw.push({ token: e.address, kind: 'erc20', spender: lc(String(e.args.spender)), amount: amount.toString(), unlimited: amount >= UNLIMITED, approved: amount > 0n });
    } else if (e.name === 'Approval' && e.args.tokenId !== undefined) {
      const spender = lc(String(e.args.approved));
      raw.push({ token: e.address, kind: 'erc721', spender, amount: String(e.args.tokenId), unlimited: false, approved: !/^0x0{40}$/.test(spender) });
    } else if (e.name === 'ApprovalForAll') {
      raw.push({ token: e.address, kind: 'operator', spender: lc(String(e.args.operator)), amount: null, unlimited: e.args.approved === true, approved: e.args.approved === true });
    }
  }
  return Promise.all(
    raw.map(async (a) => {
      const spenderHasCode = (await chain.code(a.spender, tagN)) !== '0x';
      // The spender is often not called by the approval itself, so ask the explorer about it here.
      const info = spenderHasCode ? (infos[a.spender] ?? (await source?.get(a.spender).catch(() => null))) : null;
      return { ...a, spenderHasCode, spenderVerified: info?.verified ?? null };
    }),
  );
}

async function nativeChanges(
  chain: Chain,
  from: string,
  fromBefore: bigint,
  funding: bigint,
  gasCost: bigint,
  trace: TraceFrame,
  tagN: Hex,
  maxRows: number,
): Promise<NativeChange[]> {
  const addrs = new Set<string>([from]);
  const walk = (f: TraceFrame) => {
    if (f.to && BigInt(f.value ?? '0x0') > 0n) addrs.add(lc(f.to));
    f.calls?.forEach(walk);
  };
  walk(trace);
  return Promise.all(
    [...addrs].slice(0, maxRows).map(async (address): Promise<NativeChange> => {
      const before = address === from ? fromBefore : await chain.balance(address, tagN);
      const afterRaw = await chain.balance(address, 'latest');
      const after = address === from ? afterRaw - funding : afterRaw;
      const row: NativeChange = { address, before: before.toString(), after: after.toString(), delta: (after - before).toString() };
      if (address === from) row.gasCost = gasCost.toString();
      return row;
    }),
  );
}
