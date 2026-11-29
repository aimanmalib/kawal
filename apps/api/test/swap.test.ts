// Guarded swap quote (PRD 4.10): limit choice, the measure-then-preview run on one fork, and the HTTP edge.
import { readFileSync } from 'node:fs';
import { decodeFunctionData, encodeErrorResult, encodeFunctionResult, type Hex } from 'viem';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { Config } from '../src/config.js';
import type { Preview } from '../src/engine/preview.js';
import { RpcError, type RpcCall } from '../src/engine/rpc.js';
import { dexQuoteAbi, routerAbi } from '../src/swap/abi.js';
import { chooseGuard, measuringGuard, ORACLE_OFF, type SwapLimits } from '../src/swap/guard.js';
import { erc20Abi } from '../src/engine/abi.js';
import { decodeRefusal, QuoteService, signedGas, tokenOut } from '../src/swap/quote.js';
import { config as baseConfig } from './simulate-replay.js';
import { engineOptions } from './simulate-setup.js';

const limits: SwapLimits = baseConfig.limits.swap;
const ROUTER = '0x00000000000000000000000000000000000a11ce';
const TOKEN = '0x00000000000000000000000000000000000b0b00';
const FROM = '0x00000000000000000000000000000000000c0ffe';
const FEED = '0x000000000000000000000000000000000000feed';
const ONE = 10n ** 18n;

describe('chooseGuard', () => {
  const m = { delivered: 1_000_000n, buyTaxBps: 0, sellTaxBps: 0, oracleDevBps: 120 };

  it('takes slip off what was measured and keeps the quiet oracle limit', () => {
    const { guard, ack } = chooseGuard(m, true, 999n, limits);
    expect(guard.minOut).toBe((1_000_000n * BigInt(10_000 - limits.slipBps)) / 10_000n);
    expect(guard.maxOracleDevBps).toBe(limits.oracleQuietMaxBps);
    expect(guard.probeBps).toBe(0);
    expect(guard.maxTaxBps).toBe(limits.taxMarginBps);
    expect(ack).toBeNull();
  });

  it('asks for an acknowledgement when the pool is well under the oracle', () => {
    const { guard, ack } = chooseGuard({ ...m, oracleDevBps: limits.oracleQuietBps + 310 }, true, 0n, limits);
    expect(ack).toBe('oracle-deviation');
    expect(guard.maxOracleDevBps).toBe(limits.oracleQuietBps + 310 + limits.oracleMarginBps);
  });

  it('allows the measured tax plus margin, capped, and probes an unpriced token', () => {
    const taxed = chooseGuard({ ...m, buyTaxBps: 300, sellTaxBps: 500 }, false, 0n, limits).guard;
    expect(taxed.maxTaxBps).toBe(500 + limits.taxMarginBps);
    expect(taxed.maxOracleDevBps).toBe(ORACLE_OFF);
    expect(taxed.probeBps).toBe(limits.probeBps);
    expect(chooseGuard({ ...m, buyTaxBps: 9000 }, false, 0n, limits).guard.maxTaxBps).toBe(limits.maxTaxBps);
  });

  it('falls back to the pool quote and a zero-tax allowance when the measuring run was refused', () => {
    const { guard } = chooseGuard(null, false, 2_000n, limits);
    expect(guard.minOut).toBe((2_000n * BigInt(10_000 - limits.slipBps)) / 10_000n);
    expect(guard.maxTaxBps).toBe(limits.taxMarginBps);
  });

  it('measures with nothing refused but keeps the oracle check on for priced tokens', () => {
    expect(measuringGuard(true, limits)).toMatchObject({ minOut: 0n, maxTaxBps: 10_000, maxOracleDevBps: 9_999, probeBps: 0 });
    expect(measuringGuard(false, limits)).toMatchObject({ maxOracleDevBps: ORACLE_OFF, probeBps: limits.probeBps });
  });
});

describe('router ABI', () => {
  it('names the same custom errors as KawalRouter.sol', () => {
    const src = readFileSync(new URL('../../../contracts/src/KawalRouter.sol', import.meta.url), 'utf8');
    const inSource = [...src.matchAll(/^\s*error (\w+)\(/gm)].map((x) => x[1]).sort();
    const inAbi = routerAbi.filter((x) => x.type === 'error').map((x) => x.name).sort();
    expect(inAbi).toEqual(inSource);
    expect(src).toMatch(/function buy\(address\[\] calldata path, Guard calldata g, address to, uint256 deadline\)/);
  });
});

function fakePreview(block: number, success: boolean, gasUsed: string | null = '1'): Preview {
  return { mode: 'fork', block, from: FROM, to: ROUTER, assumeFunded: false, success, revertReason: null, gasUsed, native: [], tokens: [], nfts: [], approvals: [], calls: [], warnings: [{ id: 'R16', level: 'info', subject: null, params: { blocks: 9 } }], names: {}, usd: { qie: null, tokens: {} }, contracts: {} } as unknown as Preview;
}

/** A fork answering the reads the quote makes; `buy` answers a measured Result or a router error. */
function forkRpc(opts: {
  priced: boolean;
  buy: { delivered: bigint; buyTaxBps: number; sellTaxBps: number; oracleDevBps: number } | Hex;
  poolOut?: bigint;
  meta?: { symbol: string; decimals: number };
  /** The token's feed is this old: a buy with the oracle check on reverts OracleStale, one with it off is answered. */
  staleFeedAge?: bigint;
}) {
  const calls: { method: string; params: unknown[] }[] = [];
  const rpc: RpcCall = async (_url, method, params) => {
    calls.push({ method, params });
    if (method !== 'eth_call') throw new Error(`unexpected ${method}`);
    const tx = params[0] as { to: string; data: Hex };
    if (tx.to.toLowerCase() === baseConfig.mainnet.qiedex.router.toLowerCase()) {
      return encodeFunctionResult({ abi: dexQuoteAbi, functionName: 'getAmountsOut', result: [ONE, opts.poolOut ?? 5_000_000n] });
    }
    if (tx.to.toLowerCase() === TOKEN) {
      if (!opts.meta) throw new RpcError('execution reverted', 3, '0x');
      const fn = decodeFunctionData({ abi: erc20Abi, data: tx.data }).functionName;
      if (fn === 'symbol') return encodeFunctionResult({ abi: erc20Abi, functionName: 'symbol', result: opts.meta.symbol });
      if (fn === 'decimals') return encodeFunctionResult({ abi: erc20Abi, functionName: 'decimals', result: opts.meta.decimals });
    }
    const call = decodeFunctionData({ abi: routerAbi, data: tx.data });
    if (call.functionName === 'feedOf') return encodeFunctionResult({ abi: routerAbi, functionName: 'feedOf', result: opts.priced ? '0x000000000000000000000000000000000000feed' : '0x0000000000000000000000000000000000000000' });
    if (call.functionName === 'isStable') return encodeFunctionResult({ abi: routerAbi, functionName: 'isStable', result: false });
    if (opts.staleFeedAge !== undefined && call.functionName === 'buy' && (call.args?.[1] as { maxOracleDevBps: number }).maxOracleDevBps < 10_000) {
      throw new RpcError('execution reverted', 3, encodeErrorResult({ abi: routerAbi, errorName: 'OracleStale', args: [FEED, opts.staleFeedAge] }));
    }
    if (typeof opts.buy === 'string') throw new RpcError('execution reverted', 3, opts.buy);
    return encodeFunctionResult({ abi: routerAbi, functionName: 'buy', result: opts.buy });
  };
  return { rpc, calls };
}

function service(rpc: RpcCall, seen: { data?: Hex; gas?: bigint }[] = []) {
  return new QuoteService({
    pool: { run: (job) => job({ url: 'http://fork', block: 100n, forkUrl: 'http://up' }) },
    engine: engineOptions(baseConfig, rpc),
    mainnet: baseConfig.mainnet,
    router: ROUTER,
    limits,
    measureFundingWei: ONE,
    nowSeconds: () => 1_000,
    preview: async (_lease, req) => {
      seen.push({ data: req.data as Hex, gas: req.gas });
      return fakePreview(100, true, '204241');
    },
  });
}

describe('QuoteService', () => {
  it('measures with a funded eth_call, then previews the call with the chosen limits', async () => {
    const { rpc, calls } = forkRpc({ priced: true, buy: { delivered: 4_900_000n, buyTaxBps: 0, sellTaxBps: 0, oracleDevBps: 510 } });
    const seen: { data?: Hex; gas?: bigint }[] = [];
    const q = await service(rpc, seen).quote({ from: FROM, tokenOut: TOKEN, amountIn: ONE });

    const measuring = calls.find((c) => (c.params[0] as { data: string }).data?.startsWith(seen[0]!.data!.slice(0, 10)) && c.params.length === 3)!;
    const override = measuring.params[2] as Record<string, { balance: string }>;
    expect(BigInt(override[FROM]!.balance)).toBe(2n * ONE);
    expect(q).toMatchObject({ block: 100, priced: true, ack: 'oracle-deviation', refusal: null, deadline: 1_000 + limits.deadlineSeconds });
    expect(q.measured).toEqual({ delivered: '4900000', buyTaxBps: 0, sellTaxBps: 0, oracleDevBps: 510 });
    expect(q.guard).toMatchObject({ minOut: String((4_900_000n * BigInt(10_000 - limits.slipBps)) / 10_000n), maxOracleDevBps: 510 + limits.oracleMarginBps });

    const signed = decodeFunctionData({ abi: routerAbi, data: q.tx.data });
    expect(signed.functionName).toBe('buy');
    expect(signed.args?.[1]).toMatchObject({ minOut: BigInt(q.guard.minOut), maxOracleDevBps: q.guard.maxOracleDevBps, probeBps: 0 });
    expect(seen[0]).toEqual({ data: q.tx.data, gas: BigInt(limits.gasLimit) });
    expect(q.tx).toMatchObject({ to: ROUTER, from: FROM, value: '0xde0b6b3a7640000', chainId: 1990 });
    expect(BigInt(q.tx.gas)).toBe(signedGas({ success: true, gasUsed: '204241' }, BigInt(limits.gasLimit), limits.gasMarginBps));
    expect(BigInt(q.tx.gas)).toBeLessThan(BigInt(limits.gasLimit));
  });

  it('guards a swap with a stale feed by a trial sale instead of refusing it, and says so', async () => {
    const age = 27n * 3600n;
    const { rpc } = forkRpc({ priced: true, staleFeedAge: age, buy: { delivered: 4_900_000n, buyTaxBps: 0, sellTaxBps: 0, oracleDevBps: 0 } });
    const q = await service(rpc).quote({ from: FROM, tokenOut: TOKEN, amountIn: ONE });
    expect(q.refusal).toBeNull();
    expect(q.priced).toBe(true);
    expect(q.oracleStale).toMatchObject({ ageSeconds: Number(age), maxAgeSeconds: limits.maxOracleAgeSeconds });
    expect(q.oracleStale?.feed.toLowerCase()).toBe(FEED);
    expect(q.guard).toMatchObject({ maxOracleDevBps: 10_000, probeBps: limits.probeBps });
    expect(q.measured).toMatchObject({ delivered: '4900000' });
    const signed = decodeFunctionData({ abi: routerAbi, data: q.tx.data });
    expect(signed.args?.[1]).toMatchObject({ maxOracleDevBps: 10_000, probeBps: limits.probeBps });
  });

  it('refuses for a stale feed, as the router would, when the fallback is off', async () => {
    const { rpc } = forkRpc({ priced: true, staleFeedAge: 27n * 3600n, buy: { delivered: 4_900_000n, buyTaxBps: 0, sellTaxBps: 0, oracleDevBps: 0 } });
    const strict = new QuoteService({
      pool: { run: (job) => job({ url: 'http://fork', block: 100n, forkUrl: 'http://up' }) },
      engine: engineOptions(baseConfig, rpc),
      mainnet: baseConfig.mainnet,
      router: ROUTER,
      limits: { ...limits, staleOracleFallback: false },
      measureFundingWei: ONE,
      nowSeconds: () => 1_000,
      preview: async () => fakePreview(100, false),
    });
    const q = await strict.quote({ from: FROM, tokenOut: TOKEN, amountIn: ONE });
    expect(q.refusal?.error).toBe('OracleStale');
    expect(q.refusal?.args.map((a) => a.toLowerCase())).toEqual([FEED, String(27n * 3600n)]);
    expect(q.oracleStale).toBeNull();
  });

  it('signs with the previewed gas plus the margin, within the previewed limit', () => {
    const cap = 800_000n;
    expect(signedGas({ success: true, gasUsed: '204241' }, cap, 5000)).toBe(306_362n);
    expect(signedGas({ success: true, gasUsed: '3' }, cap, 5000)).toBe(5n);
    expect(signedGas({ success: true, gasUsed: '700000' }, cap, 5000)).toBe(cap);
    expect(signedGas({ success: false, gasUsed: '204241' }, cap, 5000)).toBe(cap);
    expect(signedGas({ success: true, gasUsed: null }, cap, 5000)).toBe(cap);
    expect(signedGas({ success: true, gasUsed: '0' }, cap, 5000)).toBe(cap);
  });

  it('keeps the signed limit above half of itself so QIE bills the gas that runs', () => {
    const margin = limits.gasMarginBps;
    expect(margin).toBeLessThan(10_000);
    const used = 204_241n;
    expect(signedGas({ success: true, gasUsed: used.toString() }, BigInt(limits.gasLimit), margin) / 2n).toBeLessThan(used);
  });

  it('answers a router refusal with its name and still previews the call the user could sign', async () => {
    const data = encodeErrorResult({ abi: routerAbi, errorName: 'SellProbeFailed' });
    const { rpc } = forkRpc({ priced: false, buy: data });
    const q = await service(rpc).quote({ from: FROM, tokenOut: TOKEN, amountIn: ONE });
    expect(q.refusal).toEqual({ error: 'SellProbeFailed', args: [] });
    expect(q.measured).toBeNull();
    expect(q.guard).toMatchObject({ probeBps: limits.probeBps, maxTaxBps: limits.taxMarginBps, maxOracleDevBps: ORACLE_OFF });
  });

  it('reads the bought token\'s symbol and decimals, so a refused buy is still shown in whole tokens', async () => {
    const data = encodeErrorResult({ abi: routerAbi, errorName: 'SellProbeFailed' });
    const q = await service(forkRpc({ priced: false, buy: data, meta: { symbol: 'TRAP', decimals: 6 } }).rpc).quote({ from: FROM, tokenOut: TOKEN, amountIn: ONE });
    expect(q.token).toEqual({ symbol: 'TRAP', decimals: 6 });
    const silent = await service(forkRpc({ priced: false, buy: data }).rpc).quote({ from: FROM, tokenOut: TOKEN, amountIn: ONE });
    expect(silent.token).toEqual({ symbol: null, decimals: null });
  });

  it('keeps only decimals a wallet can show and a printable symbol', () => {
    expect(tokenOut('USDC', 6)).toEqual({ symbol: 'USDC', decimals: 6 });
    expect(tokenOut('A\u0000B\n', 0)).toEqual({ symbol: 'AB', decimals: 0 });
    expect(tokenOut('x'.repeat(40), 18).symbol).toHaveLength(32);
    for (const d of [37, -1, 1.5, '6', null]) expect(tokenOut('T', d).decimals).toBeNull();
    expect(tokenOut('  ', 18).symbol).toBeNull();
    expect(tokenOut(7, 18).symbol).toBeNull();
  });

  it('refuses a token without a QIEDEX route', async () => {
    const { rpc } = forkRpc({ priced: false, buy: '0x', poolOut: 0n });
    await expect(service(rpc).quote({ from: FROM, tokenOut: TOKEN, amountIn: ONE })).rejects.toThrow(/no QIEDEX route/);
  });

  it('decodes router errors with arguments and leaves foreign reverts as a selector', () => {
    const tax = encodeErrorResult({ abi: routerAbi, errorName: 'TaxTooHigh', args: [900, 100] });
    expect(decodeRefusal(tax)).toEqual({ error: 'TaxTooHigh', args: ['900', '100'] });
    expect(decodeRefusal('0xdeadbeef00')).toEqual({ error: 'Reverted', args: ['0xdeadbeef'] });
    expect(decodeRefusal(undefined)).toEqual({ error: 'Reverted', args: [] });
  });
});

function withRouter(router: string | null, enabled = true): Config {
  return {
    ...baseConfig,
    mainnet: { ...baseConfig.mainnet, kawal: { ...baseConfig.mainnet.kawal, router } },
    limits: { ...baseConfig.limits, swap: { ...limits, enabled } },
  };
}

describe('/v1/swap routes', () => {
  const quotes = service(forkRpc({ priced: true, buy: { delivered: 10n, buyTaxBps: 0, sellTaxBps: 0, oracleDevBps: 0 } }).rpc);

  it('stay closed without a router address or when switched off in config', async () => {
    for (const cfg of [withRouter(null), withRouter(ROUTER, false)]) {
      const app = buildApp({ config: cfg, quotes });
      expect((await app.inject({ method: 'GET', url: '/v1/swap/config' })).statusCode).toBe(404);
      const r = await app.inject({ method: 'POST', url: '/v1/swap/quote', payload: { from: FROM, tokenOut: TOKEN, amountIn: '1' } });
      expect(r.json()).toMatchObject({ error: 'swap_unavailable' });
    }
  });

  it('publish the router, the size limit and the listed tokens', async () => {
    const app = buildApp({ config: withRouter(ROUTER), quotes });
    const body = (await app.inject({ method: 'GET', url: '/v1/swap/config' })).json();
    expect(body).toMatchObject({ router: ROUTER, chainId: 1990, maxAmountWei: limits.maxAmountWei, staleAfterBlocks: baseConfig.rules.R16.maxBlocksBehind });
    expect(body.tokens).toHaveLength(limits.tokens.length);
  });

  it('validate the amount against the beta size limit', async () => {
    const app = buildApp({ config: withRouter(ROUTER), quotes });
    const over = (BigInt(limits.maxAmountWei) + 1n).toString();
    for (const amountIn of ['0', over, '1.5']) {
      const r = await app.inject({ method: 'POST', url: '/v1/swap/quote', payload: { from: FROM, tokenOut: TOKEN, amountIn } });
      expect(r.statusCode).toBe(400);
    }
  });

  it('answer a quote with warnings worded in the asked language', async () => {
    const app = buildApp({ config: withRouter(ROUTER), quotes });
    const r = await app.inject({ method: 'POST', url: '/v1/swap/quote?lang=ms', payload: { from: FROM, tokenOut: TOKEN, amountIn: ONE.toString() } });
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body).toMatchObject({ ack: null, staleAfterBlocks: baseConfig.rules.R16.maxBlocksBehind, tx: { to: ROUTER } });
    expect(body.preview.warnings[0].title).toBe(baseConfig.i18n.ms!.rules && (baseConfig.i18n.ms!.rules as Record<string, Record<string, string>>).R16!.title!.replace('{blocks}', '9'));
    expect(r.headers['access-control-allow-origin']).toBe('*');
  });
});
