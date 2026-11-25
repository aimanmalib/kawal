// The pure parts of scripts/measure-mainnet.ts: counts read from the evidence files, on frozen fixtures.
import { describe, expect, it } from 'vitest';
import { attestCounts, routerSwapRows, swapCounts } from '../../../scripts/lib/mainnet-evidence.ts';

const tx = (n: number) => `0x${String(n).repeat(64).slice(0, 64)}`;
const mainnet = [
  '## Contracts',
  '| 1 | KawalRouter.buy | `0xdead` | success | 1 |',
  '## Evidence.s.sol',
  '```text',
  '1 guarded buy QUSDC delivered 1',
  '2 tax fixture refused: TaxTooHigh(measured 1500 bps, max 500 bps)',
  '```',
  '| # | Call | Transaction | Status | Gas used |',
  '|---|---|---|---|---|',
  `| 1 | KawalRouter.buy | \`${tx(1)}\` | success | 10 |`,
  `| 2 | KawalRouter.buy | \`${tx(2)}\` | reverted (recorded on chain) | 20 |`,
  `| 3 | KawalRouter.buy | \`${tx(3)}\` | success | 30 |`,
  `| 4 | QIEDEX router.swap | \`${tx(4)}\` | reverted (recorded on chain) | 40 |`,
  '## Balances (QIE)',
].join('\n');

const token = (n: number) => `0x${String(n).padStart(40, '0')}`;
const attestations = (stated: number, rows: number[]) =>
  [
    '- Date (UTC): 2026-01-02 03:04',
    `- KawalAttest: \`${token(9)}\`; attester \`${token(8)}\``,
    `- Tokens attested: ${stated}, in 2 batches (one per report block)`,
    '| Token | Symbol | Verdict | Report block | Report hash |',
    '|---|---|---|---|---|',
    ...rows.map((b, i) => `| \`${token(i + 1)}\` | T | 2 (Check before buying) | ${b} | \`0xab\` |`),
    '## Transactions',
    `| 1 | KawalAttest.attestBatch | \`${tx(5)}\` | success | 1 |`,
  ].join('\n');

describe('swapCounts', () => {
  it('counts only KawalRouter.buy rows of the Evidence.s.sol section', () => {
    expect(swapCounts(mainnet)).toEqual({ buys: 3, through: 2, refused: 1, guarded: 1, refusedTx: [tx(2)] });
  });

  it('fails when the section is missing', () => {
    expect(() => swapCounts('## Contracts\n')).toThrow(/Evidence\.s\.sol/);
  });
});

describe('attestCounts', () => {
  it('reads the table and the stated count', () => {
    expect(attestCounts(attestations(3, [12, 10, 12]))).toEqual({
      date: '2026-01-02 03:04',
      attest: token(9),
      tokens: 3,
      batches: 2,
      firstBlock: 10,
      lastBlock: 12,
    });
  });

  it('fails when the stated count and the table disagree', () => {
    expect(() => attestCounts(attestations(4, [10, 12]))).toThrow(/states 4 tokens/);
  });
});

describe('routerSwapRows', () => {
  const head = '| # | Kind | Transaction | Block | Status | Delivered |\n|---|---|---|---|---|---|';
  it('counts the swap rows and those that went through, by the Status column', () => {
    const md = ['- Swaps sent exactly as quoted: 3', head, `| 1 | as quoted | \`${tx(1)}\` | 10 | success | 5 |`, `| 2 | trial sale | \`${tx(2)}\` | 11 | reverted | 0 |`, `| 3 | as quoted | \`${tx(3)}\` | 12 | success | 5 |`].join('\n');
    expect(routerSwapRows(md)).toEqual({ sent: 3, through: 2 });
  });
  it('fails without a Status column or without rows', () => {
    expect(() => routerSwapRows('no table')).toThrow(/Status/);
    expect(() => routerSwapRows(head)).toThrow(/no swap rows/);
  });
});
