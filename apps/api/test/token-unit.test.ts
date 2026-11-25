// Pure parts of the token check: verdict thresholds, tax arithmetic, canonical hashing, route choice.
import { decodeFunctionData, encodeFunctionResult, zeroAddress, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { v2FactoryAbi, v2PairAbi, v2RouterAbi } from '../src/engine/abi.js';
import { Chain } from '../src/engine/chain.js';
import type { RpcCall } from '../src/engine/rpc.js';
import { findRoute } from '../src/token/market.js';
import { canonicalJson, judge, reportHash, type TokenReport } from '../src/token/report.js';
import { taxBps, type Leg, type RoundTrip } from '../src/token/roundtrip.js';
import type { StaticFacts } from '../src/token/static.js';

const config = loadConfig();
const t = config.limits.tokenCheck.verdict;
const m = config.mainnet;

const leg = (taxBps: number | null, ok = true): Leg => ({ ok, taxBps, expected: '100', received: '100', reason: ok ? null : 'nope' });
const trip = (buy: number, transfer: number, sell: number | null, sellable = true): RoundTrip => ({
  buy: leg(buy),
  transfer: leg(transfer),
  sell: sell === null ? leg(null, false) : leg(sell),
  sellable,
});
const facts = (over: Partial<StaticFacts> = {}): StaticFacts => ({
  verified: true,
  name: 'T',
  symbol: 'T',
  decimals: 18,
  totalSupply: '1000',
  owner: null,
  ownerPowers: [],
  proxyTarget: null,
  topHolders: [],
  lpBurnedBps: null,
  ...over,
});
const codes = (r: ReturnType<typeof judge>) => r.reasons.map((x) => x.code);

describe('judge (verdict thresholds from config)', () => {
  it('verdict 1 when nothing is flagged', () => {
    expect(judge(trip(0, 0, 0), facts(), t)).toEqual({ verdict: 1, reasons: [], maxTaxBps: 0 });
  });

  it('verdict 2 from the caution tax threshold, 3 from the severe one, on any leg', () => {
    expect(judge(trip(0, t.cautionTaxBps - 1, 0), facts(), t).verdict).toBe(1);
    expect(judge(trip(0, t.cautionTaxBps, 0), facts(), t)).toMatchObject({ verdict: 2, maxTaxBps: t.cautionTaxBps });
    expect(codes(judge(trip(0, 0, t.severeTaxBps - 1), facts(), t))).toEqual(['tax']);
    const severe = judge(trip(t.severeTaxBps, 0, 0), facts(), t);
    expect(severe.verdict).toBe(3);
    expect(severe.reasons[0]).toEqual({ code: 'severeTax', params: { percent: (t.severeTaxBps / 100).toFixed(2) } });
  });

  it('verdict 3 when selling fails, with its reason', () => {
    const r = judge(trip(0, 0, null, false), facts(), t);
    expect(r.verdict).toBe(3);
    expect(r.reasons[0]).toEqual({ code: 'sellFailed', params: { reason: 'nope' } });
  });

  it('a failed buy is named a failed buy, not a failed sale, and still gives verdict 3', () => {
    const failedBuy: RoundTrip = { buy: { ...leg(null, false), reason: 'BUY_BLOCKED' }, transfer: null, sell: null, sellable: false };
    const r = judge(failedBuy, facts(), t);
    expect(r.verdict).toBe(3);
    expect(codes(r)).toEqual(['buyFailed']);
    expect(r.reasons[0]).toEqual({ code: 'buyFailed', params: { reason: 'BUY_BLOCKED' } });
  });

  it('a buy the router quotes at 0 tokens is an empty pool (verdict 2), not a blocked sale', () => {
    // Recorded shape (25 Nov 2026): pool reserves 1 WQIE against 1 base unit of the token, so 0.005 QIE buys nothing.
    const reason = 'Qiedex: INSUFFICIENT_OUTPUT_AMOUNT';
    const empty: RoundTrip = { buy: { ok: false, taxBps: null, expected: '0', received: '0', reason }, transfer: null, sell: null, sellable: false };
    const r = judge(empty, facts({ verified: false }), t);
    expect(codes(r)).toEqual(['emptyPool', 'unverified']);
    expect(r.verdict).toBe(2);
  });

  it('verdict 2 for owner powers, a large holder or unverified source', () => {
    expect(codes(judge(trip(0, 0, 0), facts({ owner: '0x1', ownerPowers: ['mint(address,uint256)'] }), t))).toEqual(['ownerPowers']);
    expect(judge(trip(0, 0, 0), facts({ owner: null, ownerPowers: ['mint(address,uint256)'] }), t).verdict).toBe(1);
    expect(judge(trip(0, 0, 0), facts({ topHolders: [{ address: '0xa', bps: t.topHolderBps }] }), t).verdict).toBe(1);
    expect(codes(judge(trip(0, 0, 0), facts({ topHolders: [{ address: '0xa', bps: t.topHolderBps + 1 }] }), t))).toEqual(['topHolder']);
    expect(codes(judge(trip(0, 0, 0), facts({ verified: false }), t))).toEqual(['unverified']);
    expect(judge(trip(0, 0, 0), facts({ verified: null }), t).verdict).toBe(1);
  });

  it('no pool alone is not a finding', () => {
    expect(judge(null, facts(), t)).toEqual({ verdict: 1, reasons: [{ code: 'noPool', params: {} }], maxTaxBps: null });
    expect(judge(null, facts({ verified: false }), t).verdict).toBe(2);
  });
});

describe('taxBps', () => {
  it('measures the share lost, never below zero', () => {
    expect(taxBps(1000n, 1000n)).toBe(0);
    expect(taxBps(1000n, 1200n)).toBe(0);
    expect(taxBps(1000n, 900n)).toBe(1000);
    expect(taxBps(1000n, 0n)).toBe(10000);
    expect(taxBps(0n, 0n)).toBeNull();
  });
});

describe('reportHash', () => {
  const report: TokenReport = {
    token: '0xabc',
    chainId: 1990,
    block: 1,
    route: null,
    trip: null,
    facts: facts(),
    maxTaxBps: null,
    verdict: 1,
    reasons: [],
  };

  it('does not depend on key order and changes with any fact', () => {
    const shuffled = Object.fromEntries(Object.entries(report).reverse()) as unknown as TokenReport;
    expect(canonicalJson(shuffled)).toBe(canonicalJson(report));
    expect(reportHash(shuffled)).toBe(reportHash(report));
    expect(reportHash({ ...report, block: 2 })).not.toBe(reportHash(report));
    expect(canonicalJson({ b: [1, { d: 1, c: null }], a: 'x' })).toBe('{"a":"x","b":[1,{"c":null,"d":1}]}');
  });
});

describe('findRoute', () => {
  const wqie = m.tokens.wqie!.address.toLowerCase();
  const qusdc = m.tokens.qusdc!.address.toLowerCase();
  const token = '0x00000000000000000000000000000000000000aa';
  const hop = '0x00000000000000000000000000000000000000b1';
  const pool = '0x00000000000000000000000000000000000000b2';
  const limits = { maxBuyWei: 10n ** 18n, maxReserveBps: 50 };

  // A chain with no WQIE pool for the token, a WQIE/QUSDC pool and a token/QUSDC pool.
  function stub(usdcInTokenPool: bigint, quoteOut: bigint): Chain {
    const reserves: Record<string, [string, bigint, bigint]> = {
      [hop]: [wqie, 1000n * 10n ** 18n, 50_000n * 10n ** 6n],
      [pool]: [qusdc, usdcInTokenPool, 10n ** 24n],
    };
    const rpc: RpcCall = async (_u, method, params) => {
      if (method !== 'eth_call') throw new Error(method);
      const { to, data } = (params as [{ to: string; data: Hex }])[0];
      const target = to.toLowerCase();
      if (target === m.qiedex.factory.toLowerCase()) {
        const { args } = decodeFunctionData({ abi: v2FactoryAbi, data });
        const pair = (args as unknown as string[]).map((a) => a.toLowerCase()).sort().join();
        const found = pair === [wqie, qusdc].sort().join() ? hop : pair === [token, qusdc].sort().join() ? pool : zeroAddress;
        return encodeFunctionResult({ abi: v2FactoryAbi, functionName: 'getPair', result: found as Hex });
      }
      if (target === m.qiedex.router.toLowerCase()) {
        return encodeFunctionResult({ abi: v2RouterAbi, functionName: 'getAmountsOut', result: [limits.maxBuyWei, quoteOut] });
      }
      const [t0, r0, r1] = reserves[target]!;
      const { functionName } = decodeFunctionData({ abi: v2PairAbi, data });
      if (functionName === 'token0') return encodeFunctionResult({ abi: v2PairAbi, functionName, result: t0 as Hex });
      return encodeFunctionResult({ abi: v2PairAbi, functionName: 'getReserves', result: [r0, r1, 0] });
    };
    return new Chain('stub', rpc, 1000);
  }

  it('goes through QUSDC when the token has no WQIE pool', async () => {
    const route = await findRoute(stub(10_000n * 10n ** 6n, 50n * 10n ** 6n), m, token, limits, '0x1');
    expect(route).toEqual({ pair: pool, path: [wqie, qusdc, token], amountInWei: limits.maxBuyWei });
  });

  it('scales the probe down so the QUSDC leg stays within maxReserveBps of the token pool', async () => {
    // Cap = 0.5% of 1000 QUSDC = 5 QUSDC; 1 QIE quotes 50 QUSDC, so the probe shrinks to a tenth.
    const route = await findRoute(stub(1000n * 10n ** 6n, 50n * 10n ** 6n), m, token, limits, '0x1');
    expect(route?.amountInWei).toBe(limits.maxBuyWei / 10n);
  });

  it('finds no route when the stable pool is too thin to probe', async () => {
    expect(await findRoute(stub(41n, 50n * 10n ** 6n), m, token, limits, '0x1')).toBeNull();
    expect(await findRoute(stub(41n, 50n * 10n ** 6n), m, wqie, limits, '0x1')).toBeNull();
  });
});
