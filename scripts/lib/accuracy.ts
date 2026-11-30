// Pure part of scripts/measure-accuracy.ts: what a preview said the sender of a real QIEDEX swap would send and
// receive, against what the transaction did on chain (the ERC-20 Transfer logs of its receipt, the QIE it sent as
// value and the QIE inner calls of its trace paid back to the sender), the deviation in basis points, and the
// docs/MEASURED.md section. Gas is left out of both sides. No network access.
import { cell, percentile } from './measured.ts';

export interface Log {
  address: string;
  topics: string[];
  data: string;
}

/** One frame of a `callTracer` trace (debug_traceTransaction). */
export interface Frame {
  type: string;
  from: string;
  to?: string;
  value?: string;
  error?: string;
  calls?: Frame[];
}

/** The fields of a preview answer (POST /v1/simulate) the comparison reads. */
export interface PreviewSide {
  success: boolean;
  tokens: { token: string; delta: string; logDelta: string }[];
  native: { address: string; delta: string; gasCost?: string }[];
}

/** Asset key of the native coin; tokens are keyed by their lowercase address. */
export const NATIVE = 'native';
/** Net change of the sender per asset, gas left out. Zero changes are not kept. */
export type Legs = Map<string, bigint>;

export const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
/** UniswapV2 pair events: Swap, Sync, Mint, Burn. A log with one of these comes from a pair contract. */
export const PAIR_TOPICS = [
  '0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822',
  '0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1',
  '0x4c209b5fc8ad50758f13e2e1088ba56a560dff690a1c6fef26394f4c03821c4f',
  '0xdccd412f0b1252819cb1fd330b93224ca42612892bb3f4f789976e6d81936496',
];
/** The swap functions of a UniswapV2 router, by selector. Other router calls (liquidity) are not swaps. */
export const SWAP_SELECTORS: Record<string, string> = {
  '0x38ed1739': 'swapExactTokensForTokens',
  '0x8803dbee': 'swapTokensForExactTokens',
  '0x7ff36ab5': 'swapExactETHForTokens',
  '0x4a25d94a': 'swapTokensForExactETH',
  '0x18cbafe5': 'swapExactTokensForETH',
  '0xfb3bdb41': 'swapETHForExactTokens',
  '0x5c11d795': 'swapExactTokensForTokensSupportingFeeOnTransferTokens',
  '0xb6f9de95': 'swapExactETHForTokensSupportingFeeOnTransferTokens',
  '0x791ac947': 'swapExactTokensForETHSupportingFeeOnTransferTokens',
};

const lc = (a: string) => a.toLowerCase();
const topicAddress = (topic: string) => `0x${topic.slice(-40)}`.toLowerCase();
const abs = (v: bigint) => (v < 0n ? -v : v);
const add = (legs: Legs, asset: string, v: bigint) => {
  const next = (legs.get(asset) ?? 0n) + v;
  if (next === 0n) legs.delete(asset);
  else legs.set(asset, next);
};

/** Net ERC-20 amount per token that Transfer logs move to (+) and from (−) `who`. ERC-721 Transfers (4 topics) are left out. */
export function transferNet(logs: Log[], who: string): Legs {
  const me = lc(who);
  const net: Legs = new Map();
  for (const l of logs) {
    if (l.topics.length !== 3 || lc(l.topics[0]!) !== TRANSFER_TOPIC || !/^0x[0-9a-fA-F]{64}$/.test(l.data)) continue;
    const value = BigInt(l.data);
    if (topicAddress(l.topics[2]!) === me) add(net, lc(l.address), value);
    if (topicAddress(l.topics[1]!) === me) add(net, lc(l.address), -value);
  }
  return net;
}

/**
 * QIE that inner calls of a trace moved to (+) and from (−) `who`. The top frame (the transaction's own value) is
 * left out, and so are reverted frames with everything under them. Only CALL, CREATE, CREATE2 and SELFDESTRUCT
 * frames move value; a DELEGATECALL frame repeats its parent's value without moving it.
 */
export function innerNative(trace: Frame, who: string): bigint {
  const me = lc(who);
  let net = 0n;
  const moves = new Set(['CALL', 'CREATE', 'CREATE2', 'SELFDESTRUCT']);
  const walk = (f: Frame) => {
    if (f.error) return;
    const value = BigInt(f.value ?? '0x0');
    if (value > 0n && moves.has(f.type.toUpperCase())) {
      if (f.to && lc(f.to) === me) net += value;
      if (lc(f.from) === me) net -= value;
    }
    f.calls?.forEach(walk);
  };
  if (!trace.error) trace.calls?.forEach(walk);
  return net;
}

/** What the transaction did to its sender, gas left out: Transfer logs, minus `value`, plus QIE paid back by inner calls. */
export function actualLegs(tx: { from: string; value: bigint; logs: Log[]; trace: Frame }): Legs {
  const legs = transferNet(tx.logs, tx.from);
  add(legs, NATIVE, innerNative(tx.trace, tx.from) - tx.value);
  return legs;
}

/** What the preview said, gas left out: each token's Transfer-log change, and the sender's QIE change plus its gas cost. */
export function predictedLegs(p: PreviewSide, from: string): Legs {
  const legs: Legs = new Map();
  for (const t of p.tokens) add(legs, lc(t.token), BigInt(t.logDelta));
  const row = p.native.find((n) => lc(n.address) === lc(from));
  if (row) add(legs, NATIVE, BigInt(row.delta) + BigInt(row.gasCost ?? '0'));
  return legs;
}

/**
 * |predicted − actual| in basis points of |actual|, rounded up to 1/10 000 bp so a difference never shows as 0.
 * A change predicted where none happened counts 10 000 bps (100%).
 */
export function deviationBps(predicted: bigint, actual: bigint): number {
  const diff = abs(predicted - actual);
  if (diff === 0n) return 0;
  if (actual === 0n) return 10_000;
  const scaled = diff * 100_000_000n;
  return Number((scaled + abs(actual) - 1n) / abs(actual)) / 10_000;
}

export interface LegResult {
  asset: string;
  symbol: string | null;
  decimals: number | null;
  predicted: bigint;
  actual: bigint;
  bps: number;
}

/** One row per asset either side moved, the native coin first, then tokens by address. */
export function compareLegs(predicted: Legs, actual: Legs): Omit<LegResult, 'symbol' | 'decimals'>[] {
  const assets = [...new Set([...predicted.keys(), ...actual.keys()])].sort((a, b) =>
    a === NATIVE ? -1 : b === NATIVE ? 1 : a.localeCompare(b),
  );
  return assets.map((asset) => {
    const p = predicted.get(asset) ?? 0n;
    const a = actual.get(asset) ?? 0n;
    return { asset, predicted: p, actual: a, bps: deviationBps(p, a) };
  });
}

/** Pair contracts a receipt shows activity on: the addresses that emitted a UniswapV2 Swap, Sync, Mint or Burn. */
export function pairsIn(logs: Log[]): string[] {
  return [...new Set(logs.filter((l) => PAIR_TOPICS.includes(lc(l.topics[0] ?? ''))).map((l) => lc(l.address)))];
}

/** True when the logs show activity on one of `addresses`: an event they emitted, or an ERC-20 Transfer to or from one. */
export function touches(logs: Log[], addresses: string[]): boolean {
  const set = new Set(addresses.map(lc));
  return logs.some(
    (l) =>
      set.has(lc(l.address)) ||
      (lc(l.topics[0] ?? '') === TRANSFER_TOPIC && l.topics.slice(1, 3).some((t) => set.has(topicAddress(t)))),
  );
}

export interface Candidate {
  from: string;
  to: string | null;
  input: string;
  ok: boolean;
}

/** Whether a router transaction joins the sample; when it does not, the reason it was left out. */
export function classify(tx: Candidate, router: string, own: Set<string>): { take: true; method: string } | { take: false; reason: string } {
  if (!tx.ok) return { take: false, reason: 'failed on chain' };
  if (!tx.to || lc(tx.to) !== lc(router)) return { take: false, reason: 'not sent to the router' };
  if (own.has(lc(tx.from))) return { take: false, reason: "sent by one of the project's wallets" };
  const method = SWAP_SELECTORS[lc(tx.input.slice(0, 10))];
  if (!method) return { take: false, reason: `not a swap (selector ${cell(tx.input.slice(0, 10), 10)})` };
  return { take: true, method };
}

export interface TxResult {
  hash: string;
  block: number;
  index: number;
  method: string;
  /** The sender (lowercase). */
  from: string;
  /** Pair contracts the real transaction ran on (lowercase). */
  pairs: string[];
  /** Earlier transactions in the same block with activity on one of this swap's pairs / from or to its sender. */
  earlierSamePair: number;
  earlierSameSender: number;
  /** Earlier transactions in the same block in all. */
  earlier: number;
  /** Times the preview was run: more than 1 when a run could not finish (the fork or an RPC call failed). */
  attempts: number;
  /** Set when there is no comparison: the engine failed, or answered without a fork. */
  error: string | null;
  previewSuccess: boolean;
  /** Revert or rejection reason when the preview said the transaction would fail. */
  previewReason: string | null;
  /** The balanceOf change the preview shows differs from its own Transfer logs for at least one token. */
  shownDiffers: boolean;
  legs: LegResult[];
}

export const stateDiffers = (r: TxResult) => r.earlierSamePair > 0 || r.earlierSameSender > 0;
export const worstBps = (r: TxResult) => Math.max(0, ...r.legs.map((l) => l.bps));
export const isExact = (r: TxResult) => r.previewSuccess && r.legs.every((l) => l.predicted === l.actual);

export interface Summary {
  n: number;
  exact: number;
  within1: number;
  within100: number;
  medianBps: number;
  maxBps: number;
  maxHash: string | null;
  previewFailed: number;
  /** Transactions in which the sender received something (the swap output came back to the sender). */
  received: number;
}

export function summarize(rows: TxResult[]): Summary {
  const worst = rows.map(worstBps);
  const maxBps = worst.length ? Math.max(...worst) : Number.NaN;
  return {
    n: rows.length,
    exact: rows.filter(isExact).length,
    within1: rows.filter((r) => r.previewSuccess && worstBps(r) <= 1).length,
    within100: rows.filter((r) => r.previewSuccess && worstBps(r) <= 100).length,
    medianBps: percentile(worst, 50),
    maxBps,
    maxHash: rows.find((r) => worstBps(r) === maxBps)?.hash ?? null,
    previewFailed: rows.filter((r) => !r.previewSuccess).length,
    received: rows.filter((r) => r.legs.some((l) => l.actual > 0n)).length,
  };
}

/** Signed amount in whole units with every decimal kept (trailing zeros dropped), e.g. "+12.5 QUSDC". */
export function units(v: bigint, decimals: number | null, symbol: string | null): string {
  const sign = v < 0n ? '-' : v > 0n ? '+' : '';
  const digits = abs(v).toString();
  const name = symbol === null ? 'token' : cell(symbol, 16);
  if (decimals === null || decimals === 0) return `${sign}${digits}${decimals === null ? ' base units' : ''} ${name}`;
  const padded = digits.padStart(decimals + 1, '0');
  const frac = padded.slice(-decimals).replace(/0+$/, '');
  return `${sign}${padded.slice(0, -decimals)}${frac ? `.${frac}` : ''} ${name}`;
}

export const bpsText = (n: number): string => (Number.isNaN(n) ? 'n/a' : n === 0 ? '0 bps' : `${Number(n.toFixed(4))} bps (${Number((n / 100).toFixed(6))}%)`);

export interface RunInfo {
  generated: string;
  /** Most runs of one preview when the fork or an RPC call failed. */
  maxAttempts: number;
  latest: number;
  /** Transactions asked for. */
  count: number;
  /** Only blocks below this one were taken (repeats an earlier sample); null = up to the latest block. */
  before: number | null;
  router: string;
  explorerUrl: string;
  /** Router transactions read from the explorer, newest first, until the sample was full. */
  read: number;
  /** Router transactions left out before previewing, by reason. */
  skipped: Record<string, number>;
}

function earlierText(r: TxResult): string {
  if (r.earlier === 0) return 'none';
  const others = r.earlier - r.earlierSamePair - r.earlierSameSender;
  const parts = [
    r.earlierSamePair ? `${r.earlierSamePair} on the same pair` : '',
    r.earlierSameSender ? `${r.earlierSameSender} from or to the sender` : '',
    others ? `${others} unrelated` : '',
  ];
  return parts.filter(Boolean).join(', ');
}

function verdict(s: Summary): string {
  if (s.n === 0) return 'No transaction in this group could be compared.';
  if (s.exact === s.n) return `Every one of the ${s.n} matched to the unit.`;
  if (s.within100 === s.n) return `All ${s.n} were within 1%, ${s.exact} of them to the unit.`;
  return `The result is mixed: ${s.exact} of ${s.n} matched to the unit and ${s.n - s.within100} were more than 1% off. Each one is in the table below.`;
}

const elsewhere = (n: number) =>
  n === 0 ? '' : `; in the other ${n === 1 ? 'one' : n} the output went to another address, so only what the sender paid is compared`;

function groupLines(s: Summary, txUrl: (h: string) => string): string[] {
  if (s.n === 0) return ['- None in this sample.'];
  const largest = s.maxHash && s.maxBps > 0 ? ` ([\`${s.maxHash.slice(0, 10)}…\`](${txUrl(s.maxHash)}))` : '';
  return [
    `- Matched to the unit on every token: ${s.exact} of ${s.n}`,
    `- Within 0.01% (1 bp) on every token: ${s.within1} of ${s.n}; within 1% (100 bps): ${s.within100} of ${s.n}`,
    `- Median deviation: ${bpsText(s.medianBps)}; largest: ${bpsText(s.maxBps)}${largest}`,
    `- Preview said the transaction would fail: ${s.previewFailed} of ${s.n}`,
    `- The sender received the swap's output in ${s.received} of ${s.n}${elsewhere(s.n - s.received)}`,
    `- ${verdict(s)}`,
  ];
}

/** How varied the sample is: wallets (and the busiest one's share) and pairs. */
function spread(rows: TxResult[]): string {
  const bySender = new Map<string, number>();
  for (const r of rows) bySender.set(r.from, (bySender.get(r.from) ?? 0) + 1);
  const busiest = Math.max(0, ...bySender.values());
  const pairs = new Set(rows.flatMap((r) => r.pairs)).size;
  return `They come from ${bySender.size} different wallets (the busiest sent ${busiest}) and ran on ${pairs} different pairs.`;
}

/** The docs/MEASURED.md section: how the sample was chosen and previewed, the results by group, every row. */
export function accuracyLines(run: RunInfo, rows: TxResult[]): string[] {
  const txUrl = (h: string) => `${run.explorerUrl}/tx/${h}`;
  const compared = rows.filter((r) => r.error === null);
  const clean = compared.filter((r) => !stateDiffers(r));
  const apart = compared.filter(stateDiffers);
  const failed = rows.filter((r) => r.error !== null);
  const blocks = rows.map((r) => r.block);
  const skipped = Object.entries(run.skipped).map(([reason, n]) => `${n} ${reason}`);
  const shownDiffers = compared.filter((r) => r.shownDiffers).length;
  const retried = rows.filter((r) => r.attempts > 1).length;
  const maxAttempts = run.maxAttempts;
  const legText = (r: TxResult, side: 'predicted' | 'actual') => r.legs.map((l) => units(l[side], l.decimals, l.symbol)).join('; ') || 'nothing';
  return [
    '## Preview accuracy on swaps by other wallets',
    '',
    `Generated by \`node scripts/measure-accuracy.ts\` on ${run.generated} UTC, latest block ${run.latest}${run.before === null ? '' : `, taking only blocks below ${run.before}`}.`,
    `The sample: the ${rows.length} most recent successful swaps (${run.count} asked for) that wallets outside the project sent straight to the QIEDEX router \`${run.router}\`, in blocks ${Math.min(...blocks)} to ${Math.max(...blocks)}, read newest first from the explorer and checked against the RPC. The project's own wallets (\`config/mainnet.json\`: \`kawal.internalWallets\`, \`attesters\`, \`kawal.plansTreasury\`) are left out. Router transactions read: ${run.read}; left out before previewing: ${skipped.length ? skipped.join(', ') : 'none'}. ${spread(rows)}`,
    "Each one was previewed with Kawal's own engine, the code behind `POST /v1/simulate` run in process (not the live site), on a local anvil fork of QIE mainnet at the block before the transaction, with the transaction's own from, to, data, value and gas limit; the sender is not funded. The fork's next block gets the real block's timestamp, so deadline checks see the time the transaction saw; the script changes nothing else on the fork.",
    "Compared, for the sender and without gas on either side: each token's net change in the preview's Transfer logs against the Transfer logs of the real receipt, and the sender's QIE change in the preview against the QIE the transaction sent as value less the QIE its inner calls paid back (the real call trace, `debug_traceTransaction`). The deviation of a transaction is that of its worst token, |predicted − actual| / |actual| in basis points; a change predicted where none happened, so also a preview that said a successful transaction would fail, counts as 10,000 bps (100%).",
    "What this shows is whether the engine computes what the chain computed from the same starting state. It does not measure how far a pool moves between a preview and the block that includes the transaction: another swap in between changes the result, which is why a guarded swap through `KawalRouter` carries a minimum output.",
    '',
    `Transactions with no earlier transaction in their block on the same pair or from or to the same sender, so the fork holds the state they ran on (${clean.length}):`,
    ...groupLines(summarize(clean), txUrl),
    '',
    `Reported apart: transactions with an earlier transaction in their block on the same pair or from or to the same sender, so the fork at the block before does not hold the state they ran on (${apart.length}):`,
    ...groupLines(summarize(apart), txUrl),
    '',
    `Not compared (${failed.length}): ${failed.length ? failed.map((r) => `[\`${r.hash.slice(0, 10)}…\`](${txUrl(r.hash)}) ${cell(r.error, 120)}`).join('; ') : 'none'}. A preview that could not run because the fork or an RPC call failed was run again after a pause, up to ${maxAttempts} runs in all; ${retried} needed more than one.`,
    `The balance change the preview shows (balanceOf before and after) ${shownDiffers ? `differs from its own Transfer logs in ${shownDiffers} transactions` : 'equals its own Transfer logs in every compared transaction'}.`,
    '',
    '| Transaction | Block | Index | Method | Earlier in block | Predicted for the sender | On chain for the sender | Deviation |',
    '|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => {
      const predicted = r.error !== null ? 'not previewed' : r.previewSuccess ? legText(r, 'predicted') : `fails: ${cell(r.previewReason, 60)}`;
      const deviation = r.error !== null ? 'n/a' : isExact(r) ? 'exact' : r.legs.map((l) => (l.predicted === l.actual ? 'exact' : bpsText(l.bps))).join('; ');
      return `| [\`${r.hash.slice(0, 10)}…\`](${txUrl(r.hash)}) | ${r.block} | ${r.index} | ${r.method} | ${earlierText(r)} | ${predicted} | ${legText(r, 'actual')} | ${deviation} |`;
    }),
  ];
}
