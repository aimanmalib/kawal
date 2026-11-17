// Pure reader for evidence/swaps.md, which scripts/swap-mainnet.sh writes after sending the project's own swaps.
// scripts/measure-swaps.ts turns the summary into a section of docs/MEASURED.md.
import { percentile } from './measured.ts';

export interface SwapRow {
  n: number;
  /** Sent exactly as quoted, or the same buy with the trial sale switched on. */
  trialSale: boolean;
  /** Sent as quoted after quotes began to ask for the preview's gas plus a margin instead of a fixed limit. */
  gasFromPreview: boolean;
  quoteBlock: number;
  /** What the quote's own run of the call delivered on a fork at the quote block. */
  preview: bigint;
  previewGas: number | null;
  tx: string;
  block: number;
  ok: boolean;
  /** From the GuardedSwap event; null when the swap reverted. */
  delivered: bigint | null;
  /** Gas billed, from the receipt (on QIE at least about half of the gas limit). */
  gasUsed: number;
  /** Gas the call ran, from the call trace; null when the trace was not available. */
  execGas: number | null;
  /** The gas limit the quote asked the wallet to sign with; null when not recorded. */
  gasLimit: number | null;
}

/** Swaps sent with the gas limit from the preview: what the wallet was billed against what the call ran. */
export interface PreviewGasSummary {
  sent: number;
  through: number;
  exact: number;
  medianGasLimit: number;
  medianBilledGas: number;
  medianExecGas: number;
}

export interface SwapSummary {
  date: string;
  quoted: number;
  quotedThrough: number;
  /** Quoted swaps the preview said would go through that reverted on chain. */
  previewOkChainFailed: number;
  exact: number;
  /** Largest shortfall of delivered against the preview, in basis points of the preview (0 when none). */
  worstShortfallBps: number;
  /** Largest amount delivered above the preview, in basis points of the preview (0 when none). */
  worstSurplusBps: number;
  withinSlip: number;
  firstBlock: number;
  lastBlock: number;
  /** Median gas billed for the quoted swaps that went through. */
  medianBilledGas: number;
  /** Median execution gas without and with the trial sale (NaN when no row has a trace). */
  medianExecGas: number;
  trialSales: number;
  trialSalesThrough: number;
  medianExecGasTrialSale: number | null;
  /** Null when no swap was sent with the gas limit from the preview. */
  previewGas: PreviewGasSummary | null;
}

const KINDS = ['as quoted', 'trial sale', 'gas from preview'];
const num = (cell: string): number | null => (/^\d+$/.test(cell) ? Number(cell) : null);
const cells = (line: string): string[] => line.split('|').slice(1, -1).map((c) => c.trim());

export function swapRows(swapsMd: string): SwapRow[] {
  const rows = swapsMd
    .split('\n')
    .map(cells)
    .filter((c) => c.length === 13 && /^\d+$/.test(c[0]!));
  if (rows.length === 0) throw new Error('no swap rows in evidence/swaps.md');
  return rows.map((c) => {
    const [n, kind, quoteBlock, preview, previewGas, , tx, block, status, delivered, gasUsed, execGas, gasLimit] = c as [string, ...string[]];
    if (!KINDS.includes(kind!)) throw new Error(`swap ${n}: unknown kind "${kind}"`);
    const ok = status === 'success';
    return {
      n: Number(n),
      trialSale: kind === 'trial sale',
      gasFromPreview: kind === 'gas from preview',
      quoteBlock: Number(quoteBlock),
      preview: BigInt(preview!),
      previewGas: num(previewGas!),
      tx: tx!.replace(/`/g, ''),
      block: Number(block),
      ok,
      delivered: ok && /^\d+$/.test(delivered!) ? BigInt(delivered!) : null,
      gasUsed: Number(gasUsed),
      execGas: num(execGas!),
      gasLimit: num(gasLimit!),
    };
  });
}

/** Signed difference of delivered against the preview, in basis points of the preview, rounded toward zero. */
export const diffBps = (preview: bigint, delivered: bigint): number =>
  preview === 0n ? 0 : Number(((delivered - preview) * 10_000n) / preview);

const execOf = (rows: SwapRow[]): number[] => rows.flatMap((r) => (r.execGas === null ? [] : [r.execGas]));

export function swapSummary(swapsMd: string, slipBps: number): SwapSummary {
  const date = /^- Date \(UTC\): (.+)$/m.exec(swapsMd)?.[1];
  if (!date) throw new Error('date not found in evidence/swaps.md');
  const rows = swapRows(swapsMd);
  const quoted = rows.filter((r) => !r.trialSale && !r.gasFromPreview);
  const through = quoted.filter((r) => r.ok && r.delivered !== null);
  const trials = rows.filter((r) => r.trialSale);
  const trialsThrough = trials.filter((r) => r.ok);
  const diffs = through.map((r) => diffBps(r.preview, r.delivered!));
  return {
    date,
    quoted: quoted.length,
    quotedThrough: through.length,
    previewOkChainFailed: quoted.length - through.length,
    exact: through.filter((r) => r.delivered === r.preview).length,
    worstShortfallBps: Math.max(0, ...diffs.map((d) => -d)),
    worstSurplusBps: Math.max(0, ...diffs),
    withinSlip: diffs.filter((d) => -d <= slipBps).length,
    firstBlock: Math.min(...rows.map((r) => r.block)),
    lastBlock: Math.max(...rows.map((r) => r.block)),
    medianBilledGas: percentile(through.map((r) => r.gasUsed), 50),
    medianExecGas: percentile(execOf(through), 50),
    trialSales: trials.length,
    trialSalesThrough: trialsThrough.length,
    medianExecGasTrialSale: execOf(trialsThrough).length ? percentile(execOf(trialsThrough), 50) : null,
    previewGas: previewGasSummary(rows.filter((r) => r.gasFromPreview)),
  };
}

function previewGasSummary(sent: SwapRow[]): PreviewGasSummary | null {
  if (sent.length === 0) return null;
  const through = sent.filter((r) => r.ok && r.delivered !== null);
  const limits = through.flatMap((r) => (r.gasLimit === null ? [] : [r.gasLimit]));
  return {
    sent: sent.length,
    through: through.length,
    exact: through.filter((r) => r.delivered === r.preview).length,
    medianGasLimit: percentile(limits, 50),
    medianBilledGas: percentile(through.map((r) => r.gasUsed), 50),
    medianExecGas: percentile(execOf(through), 50),
  };
}
