// The pure part of scripts/measure-accuracy.ts: a preview's predicted changes for the sender against a real receipt and
// call trace, on two QIEDEX swaps by outside wallets recorded from mainnet (fixtures/accuracy-swaps.json).
import { readFileSync } from 'node:fs';
import { toEventSelector, toFunctionSelector } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  accuracyLines,
  actualLegs,
  classify,
  compareLegs,
  deviationBps,
  innerNative,
  isExact,
  NATIVE,
  PAIR_TOPICS,
  pairsIn,
  predictedLegs,
  summarize,
  SWAP_SELECTORS,
  touches,
  TRANSFER_TOPIC,
  transferNet,
  units,
  type Frame,
  type Log,
  type PreviewSide,
  type TxResult,
} from '../../../scripts/lib/accuracy.ts';
import { v2RouterAbi } from '../src/engine/abi.js';

interface Recorded { name: string; hash: string; from: string; value: string; logs: Log[]; trace: Frame; preview: PreviewSide }
const fixture = JSON.parse(readFileSync(new URL('./fixtures/accuracy-swaps.json', import.meta.url), 'utf8')) as { swaps: Recorded[] };
const [toQie, exactOut] = fixture.swaps as [Recorded, Recorded];

const A = '0xaaaa00000000000000000000000000000000000a';
const B = '0xbbbb00000000000000000000000000000000000b';
const T = '0xcccc00000000000000000000000000000000000c';
const upper = (a: string) => `0x${a.slice(2).toUpperCase()}`;
const word = (a: string) => `0x${a.slice(2).padStart(64, '0')}`;
const amount = (v: bigint) => `0x${v.toString(16).padStart(64, '0')}`;
const transfer = (token: string, from: string, to: string, v: bigint): Log => ({ address: token, topics: [TRANSFER_TOPIC, word(from), word(to)], data: amount(v) });
const real = (r: Recorded) => actualLegs({ from: r.from, value: BigInt(r.value), logs: r.logs, trace: r.trace });

describe('constants', () => {
  it('names every swap function of the router ABI by its selector, and nothing else', () => {
    const swaps = v2RouterAbi.filter((f) => f.type === 'function' && f.name.startsWith('swap'));
    expect(Object.fromEntries(swaps.map((f) => [toFunctionSelector(f), f.name]))).toEqual(SWAP_SELECTORS);
  });
  it('holds the event topics of Transfer and of the UniswapV2 pair events', () => {
    expect(TRANSFER_TOPIC).toBe(toEventSelector('Transfer(address,address,uint256)'));
    expect(PAIR_TOPICS).toEqual(
      ['Swap(address,uint256,uint256,uint256,uint256,address)', 'Sync(uint112,uint112)', 'Mint(address,uint256,uint256)', 'Burn(address,uint256,uint256,address)'].map((s) => toEventSelector(s)),
    );
  });
});

describe('recorded swaps by outside wallets', () => {
  it('token to QIE: the QIE comes back through an inner call, and the preview matched both legs to the unit', () => {
    const actual = real(toQie);
    expect(actual.get(NATIVE)).toBeGreaterThan(0n);
    expect([...actual.values()].filter((v) => v < 0n)).toHaveLength(1);
    const legs = compareLegs(predictedLegs(toQie.preview, toQie.from), actual);
    expect(legs.map((l) => l.bps)).toEqual([0, 0]);
    expect(legs[0]!.asset).toBe(NATIVE);
  });

  it('QIE to an exact amount of tokens: the router refunds part of the value, and the preview predicted the refund', () => {
    const sent = BigInt(exactOut.value);
    const native = real(exactOut).get(NATIVE)!;
    expect(native).toBeLessThan(0n);
    expect(-native).toBeLessThan(sent);
    expect(compareLegs(predictedLegs(exactOut.preview, exactOut.from), real(exactOut)).every((l) => l.bps === 0 && l.predicted === l.actual)).toBe(true);
  });

  it('leaves gas out of the prediction: the native row minus its gas cost', () => {
    const row = toQie.preview.native[0]!;
    expect(BigInt(row.gasCost!)).toBeGreaterThan(0n);
    expect(predictedLegs(toQie.preview, toQie.from).get(NATIVE)).toBe(BigInt(row.delta) + BigInt(row.gasCost!));
  });

  it('finds the pair a swap ran on, and sees another transaction touch it', () => {
    const pairs = pairsIn(toQie.logs);
    expect(pairs).toHaveLength(1);
    expect(touches([transfer(T, A, pairs[0]!, 1n)], pairs)).toBe(true);
    expect(touches([{ address: pairs[0]!, topics: [PAIR_TOPICS[1]!], data: '0x' }], pairs)).toBe(true);
    expect(touches([transfer(T, A, B, 1n)], pairs)).toBe(false);
  });

  it('reports a one-unit miss on the output as a deviation, not as exact', () => {
    const shifted: PreviewSide = { ...exactOut.preview, tokens: exactOut.preview.tokens.map((t) => (BigInt(t.logDelta) > 0n ? { ...t, logDelta: (BigInt(t.logDelta) - 1n).toString() } : t)) };
    const legs = compareLegs(predictedLegs(shifted, exactOut.from), real(exactOut));
    expect(legs.filter((l) => l.predicted !== l.actual)).toHaveLength(1);
    expect(Math.max(...legs.map((l) => l.bps))).toBeGreaterThan(0);
  });
});

describe('transferNet and innerNative', () => {
  it('nets ERC-20 transfers in and out of the sender per token, and leaves out ERC-721 and other addresses', () => {
    const logs = [transfer(T, A, B, 5n), transfer(T, B, A, 2n), transfer(B, A, T, 7n), { ...transfer(T, B, A, 9n), topics: [...transfer(T, B, A, 9n).topics, word(A)] }];
    expect(transferNet(logs, upper(A))).toEqual(new Map([[T, -3n], [B, -7n]]));
    expect(transferNet([transfer(T, B, A, 4n), transfer(T, A, B, 4n)], A).size).toBe(0);
  });

  it('counts QIE moved by inner calls only, and skips reverted frames, delegate calls and the top frame', () => {
    const trace: Frame = {
      type: 'CALL', from: A, to: B, value: '0x64',
      calls: [
        { type: 'CALL', from: B, to: A, value: '0xa' },
        { type: 'DELEGATECALL', from: B, to: T, value: '0x64' },
        { type: 'CALL', from: B, to: T, value: '0x0', error: 'execution reverted', calls: [{ type: 'CALL', from: T, to: A, value: '0x5' }] },
        { type: 'CALL', from: B, to: T, value: '0x0', calls: [{ type: 'CALL', from: T, to: A, value: '0x3' }] },
      ],
    };
    expect(innerNative(trace, A)).toBe(13n);
    expect(innerNative({ ...trace, error: 'out of gas' }, A)).toBe(0n);
    expect(actualLegs({ from: A, value: 100n, logs: [], trace }).get(NATIVE)).toBe(-87n);
  });
});

describe('deviationBps', () => {
  it('is 0 only for an exact match and rounds any other difference up', () => {
    expect(deviationBps(5n, 5n)).toBe(0);
    expect(deviationBps(1_000_001n, 1_000_000n)).toBe(0.01);
    expect(deviationBps(10_000_000_001n, 10_000_000_000n)).toBe(0.0001);
    expect(deviationBps(-99n, -100n)).toBe(100);
    expect(deviationBps(100n, -100n)).toBe(20_000);
  });
  it('counts a change predicted where none happened as 100%', () => {
    expect(deviationBps(3n, 0n)).toBe(10_000);
    expect(deviationBps(0n, 3n)).toBe(10_000);
  });
});

describe('classify', () => {
  const router = '0x08cd2e72e156D8563B4351eb4065C262A9f553Ef';
  const own = new Set([A]);
  const swap = { from: B, to: router.toLowerCase(), input: '0x38ed1739' + '00'.repeat(32), ok: true };
  it('takes a successful swap sent straight to the router by an outside wallet', () => {
    expect(classify(swap, router, own)).toEqual({ take: true, method: 'swapExactTokensForTokens' });
  });
  it('gives the reason for everything else', () => {
    expect(classify({ ...swap, ok: false }, router, own)).toEqual({ take: false, reason: 'failed on chain' });
    expect(classify({ ...swap, to: T }, router, own)).toEqual({ take: false, reason: 'not sent to the router' });
    expect(classify({ ...swap, from: upper(A) }, router, own)).toEqual({ take: false, reason: "sent by one of the project's wallets" });
    expect(classify({ ...swap, input: '0xf305d719' }, router, own)).toEqual({ take: false, reason: 'not a swap (selector 0xf305d719)' });
  });
});

const row = (n: number, over: Partial<TxResult> = {}): TxResult => ({
  hash: `0x${String(n).repeat(64).slice(0, 64)}`,
  block: 100 + n,
  index: 0,
  method: 'swapExactTokensForTokens',
  from: n % 2 ? A : B,
  pairs: [n < 3 ? T : A],
  earlierSamePair: 0,
  earlierSameSender: 0,
  earlier: 0,
  attempts: 1,
  error: null,
  previewSuccess: true,
  previewReason: null,
  shownDiffers: false,
  legs: [
    { asset: NATIVE, symbol: 'QIE', decimals: 18, predicted: -(10n ** 18n), actual: -(10n ** 18n), bps: 0 },
    { asset: T, symbol: 'QUSDC', decimals: 6, predicted: 2_500_000n, actual: 2_500_000n, bps: 0 },
  ],
  ...over,
});
const off = (bps: number) => ({ legs: [{ asset: T, symbol: 'QUSDC', decimals: 6, predicted: 1n, actual: 2n, bps }] });

describe('summarize and the MEASURED.md section', () => {
  const run = { generated: '2026-01-02 03:04', maxAttempts: 3, latest: 999, count: 6, before: null, router: '0x08cd2e72e156D8563B4351eb4065C262A9f553Ef', explorerUrl: 'https://x.test', read: 9, skipped: { 'failed on chain': 2, 'not a swap (selector 0xf305d719)': 1 } };
  const rows = [
    row(1),
    row(2, off(0.5)),
    row(3, off(250)),
    row(4, { previewSuccess: false, previewReason: 'UniswapV2Router: EXPIRED', legs: [{ asset: T, symbol: 'QUSDC', decimals: 6, predicted: 0n, actual: 7n, bps: 10_000 }] }),
    row(5, { index: 1, earlier: 1, earlierSamePair: 1, ...off(40) }),
    row(6, { error: 'the engine failed: fork reset failed', attempts: 2, legs: [] }),
  ];

  it('counts exact, within 1 bp and within 1%, and finds the median and the largest deviation', () => {
    const s = summarize(rows.slice(0, 4));
    expect(s).toMatchObject({ n: 4, exact: 1, within1: 2, within100: 2, previewFailed: 1, medianBps: 0.5, maxBps: 10_000, maxHash: rows[3]!.hash, received: 4 });
    expect(isExact(rows[1]!)).toBe(false);
  });

  it('writes the groups apart, lists what was left out, and says when the result is mixed', () => {
    const text = accuracyLines(run, rows).join('\n');
    expect(text).toContain('Router transactions read: 9; left out before previewing: 2 failed on chain, 1 not a swap (selector 0xf305d719). They come from 2 different wallets (the busiest sent 3) and ran on 2 different pairs.');
    expect(text).toContain('so the fork holds the state they ran on (4):\n- Matched to the unit on every token: 1 of 4');
    expect(text).toContain('The result is mixed: 1 of 4 matched to the unit and 2 were more than 1% off.');
    expect(text).toContain('does not hold the state they ran on (1):\n- Matched to the unit on every token: 0 of 1');
    expect(text).toContain('Not compared (1): [`0x66666666…`](https://x.test/tx/0x6666666666666666666666666666666666666666666666666666666666666666) the engine failed fork reset failed.');
    expect(text).toContain('was run again after a pause, up to 3 runs in all; 1 needed more than one.');
    expect(text).toContain('| fails: UniswapV2Router EXPIRED | +0.000007 QUSDC | 10000 bps (100%) |');
    expect(text).toContain('| 1 | swapExactTokensForTokens | 1 on the same pair |');
    expect(text).toContain('| -1 QIE; +2.5 QUSDC | -1 QIE; +2.5 QUSDC | exact |');
  });

  it('formats amounts with every decimal and no trailing zeros', () => {
    expect(units(-1_234_500n, 6, 'QUSDC')).toBe('-1.2345 QUSDC');
    expect(units(5n, 18, 'WQIE')).toBe('+0.000000000000000005 WQIE');
    expect(units(7n, null, null)).toBe('+7 base units token');
  });
});
