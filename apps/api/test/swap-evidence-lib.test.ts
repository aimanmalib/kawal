// The pure parts of scripts/measure-swaps.ts: the swap evidence table read back, on a frozen fixture.
import { describe, expect, it } from 'vitest';
import { diffBps, swapRows, swapSummary } from '../../../scripts/lib/swap-evidence.ts';

const tx = (n: number) => `\`0x${String(n).repeat(64).slice(0, 64)}\``;
const row = (n: number, kind: string, preview: number, prevGas: string, status: string, delivered: string, gas: number, exec = '-', limit = '800000') =>
  `| ${n} | ${kind} | ${100 + n} | ${preview} | ${prevGas} | 1 | ${tx(n)} | ${200 + n} | ${status} | ${delivered} | ${gas} | ${exec} | ${limit} |`;
const swaps = (rows: string[]) =>
  [
    '# Guarded swaps on QIE mainnet',
    '- Date (UTC): 2026-01-02 03:04',
    '| # | Kind | Quote block | Preview delivered | Preview gas | Min out | Transaction | Block | Status | Delivered | Gas used | Execution gas | Gas limit |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...rows,
  ].join('\n');

const fixture = swaps([
  row(1, 'as quoted', 10_000, '180000', 'success', '10000', 400_000, '200000'),
  row(2, 'as quoted', 10_000, '180000', 'success', '9850', 400_000, '201000'),
  row(3, 'as quoted', 10_000, '-', 'success', '10020', 401_000),
  row(4, 'as quoted', 10_000, '180000', 'reverted (recorded on chain)', '-', 400_000, '90000'),
  row(5, 'trial sale', 10_000, '180000', 'success', '9900', 400_000, '310000'),
  row(6, 'trial sale', 10_000, '180000', 'success', '9900', 400_000, '312000'),
  row(7, 'gas from preview', 10_000, '180000', 'success', '10000', 180_000, '203000', '270000'),
  row(8, 'gas from preview', 10_000, '181000', 'success', '9990', 181_000, '204000', '271500'),
  row(9, 'gas from preview', 10_000, '180000', 'reverted (recorded on chain)', '-', 270_000, '270000', '270000'),
]);

describe('swap evidence', () => {
  it('reads every row, with the kind, the status and the delivered amount', () => {
    const rows = swapRows(fixture);
    expect(rows).toHaveLength(9);
    expect(rows[3]).toMatchObject({ n: 4, trialSale: false, gasFromPreview: false, ok: false, delivered: null, gasUsed: 400_000, execGas: 90_000, gasLimit: 800_000 });
    expect(rows[6]).toMatchObject({ n: 7, trialSale: false, gasFromPreview: true, gasLimit: 270_000 });
    expect(rows[4]).toMatchObject({ trialSale: true, ok: true, delivered: 9900n, quoteBlock: 105, block: 205 });
    expect(rows[2]).toMatchObject({ previewGas: null, execGas: null });
  });

  it('measures the delivered amount against the preview in basis points of the preview', () => {
    expect(diffBps(10_000n, 9_850n)).toBe(-150);
    expect(diffBps(10_000n, 10_020n)).toBe(20);
    expect(diffBps(0n, 5n)).toBe(0);
  });

  it('summarises the quoted swaps apart from the trial sales and the swaps with gas from the preview', () => {
    expect(swapSummary(fixture, 100)).toEqual({
      date: '2026-01-02 03:04',
      quoted: 4,
      quotedThrough: 3,
      previewOkChainFailed: 1,
      exact: 1,
      worstShortfallBps: 150,
      worstSurplusBps: 20,
      withinSlip: 2,
      firstBlock: 201,
      lastBlock: 209,
      medianBilledGas: 400_000,
      medianExecGas: 200_000,
      trialSales: 2,
      trialSalesThrough: 2,
      medianExecGasTrialSale: 310_000,
      previewGas: { sent: 3, through: 2, exact: 1, medianGasLimit: 270_000, medianBilledGas: 180_000, medianExecGas: 203_000 },
    });
    expect(swapSummary(swaps(fixture.split('\n').slice(0, -3)), 100).previewGas).toBeNull();
  });

  it('refuses a table without rows, an unknown kind or a missing date', () => {
    expect(() => swapRows(swaps([]))).toThrow(/no swap rows/);
    expect(() => swapRows(swaps([row(1, 'other', 1, '1', 'success', '1', 1)]))).toThrow(/unknown kind/);
    expect(() => swapRows(swaps([row(1, 'as quoted', 1, '1', 'success', '1', 1).replace(/ 800000 \|$/, '')]))).toThrow(/no swap rows/);
    expect(() => swapSummary(fixture.replace(/^- Date.*$/m, ''), 100)).toThrow(/date not found/);
  });
});
