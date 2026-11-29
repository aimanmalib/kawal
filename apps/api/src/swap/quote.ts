// POST /v1/swap/quote engine (PRD 4.10): on one fork, run the KawalRouter buy itself with permissive limits to
// measure what it would deliver, pick the limits from that measurement, then preview the exact call the user
// will sign. Nothing here signs or sends a transaction on QIE mainnet.
import { decodeErrorResult, decodeFunctionResult, encodeFunctionData, toHex, type Hex } from 'viem';
import type { Mainnet } from '../config.js';
import { Chain } from '../engine/chain.js';
import { erc20Abi } from '../engine/abi.js';
import type { ForkLease } from '../engine/pool.js';
import type { Preview, SimulateRequest } from '../engine/preview.js';
import { RpcError } from '../engine/rpc.js';
import type { PoolLike } from '../engine/service.js';
import { simulateOnFork, type EngineOptions } from '../engine/simulate.js';
import { dexQuoteAbi, routerAbi } from './abi.js';
import { chooseGuard, measuringGuard, type Guard, type Measured, type SwapLimits } from './guard.js';

export interface QuoteRequest {
  from: string;
  tokenOut: string;
  amountIn: bigint;
}

export interface Refusal {
  error: string;
  args: string[];
}

export interface Quote {
  block: number;
  router: string;
  path: string[];
  amountIn: string;
  priced: boolean;
  poolQuote: string;
  /** What the bought token says about itself (`symbol()`, `decimals()`); null where it does not answer sensibly. */
  token: TokenOut;
  measured: { delivered: string; buyTaxBps: number; sellTaxBps: number; oracleDevBps: number } | null;
  refusal: Refusal | null;
  guard: { minOut: string; maxTaxBps: number; maxOracleDevBps: number; probeBps: number; maxOracleAge: number };
  ack: 'oracle-deviation' | null;
  /**
   * Set when the token's QIE Oracle feed was older than the router accepts: the swap is then guarded like an unpriced
   * token (a trial sale in the same transaction, the oracle check off) instead of being refused for the feed's age.
   */
  oracleStale: { feed: string; ageSeconds: number; maxAgeSeconds: number } | null;
  deadline: number;
  tx: { chainId: number; from: string; to: string; data: Hex; value: string; gas: string };
  preview: Preview;
}

export interface TokenOut {
  symbol: string | null;
  decimals: number | null;
}

/** Longest symbol shown; a longer one is cut rather than trusted to fit the page. */
const SYMBOL_MAX = 32;

/** Keeps decimals a wallet could display (0–36) and a printable symbol; anything else is unknown. */
export function tokenOut(symbol: unknown, decimals: unknown): TokenOut {
  const d = typeof decimals === 'number' && Number.isInteger(decimals) && decimals >= 0 && decimals <= 36 ? decimals : null;
  const s = typeof symbol === 'string' ? symbol.replace(/\p{Cc}/gu, '').trim().slice(0, SYMBOL_MAX) : '';
  return { symbol: s || null, decimals: d };
}

export class SwapRouteError extends Error {
  override name = 'SwapRouteError';
}

export interface QuoteOptions {
  pool: PoolLike;
  engine: EngineOptions;
  mainnet: Mainnet;
  router: string;
  limits: SwapLimits;
  /** Balance given to `from` for the measuring call only (the previewed call uses the real balance). */
  measureFundingWei: bigint;
  nowSeconds?: () => number;
  preview?: (lease: ForkLease, req: SimulateRequest, o: EngineOptions) => Promise<Preview>;
}

const lc = (a: string) => a.toLowerCase();

export class QuoteService {
  constructor(private readonly o: QuoteOptions) {}

  quote(req: QuoteRequest): Promise<Quote> {
    return this.o.pool.run((lease) => this.onFork(lease, req));
  }

  private async onFork(lease: ForkLease, req: QuoteRequest): Promise<Quote> {
    const o = this.o;
    const chain = new Chain(lease.url, o.engine.rpc, o.engine.rpcTimeoutMs);
    const tag = toHex(lease.block);
    const wqie = o.mainnet.tokens.wqie!.address;
    const path = [wqie, req.tokenOut];
    const from = lc(req.from);

    const amounts = await chain.read<readonly bigint[]>(o.mainnet.qiedex.router, dexQuoteAbi, 'getAmountsOut', [req.amountIn, path], tag);
    const poolQuote = amounts?.at(-1) ?? 0n;
    if (poolQuote === 0n) throw new SwapRouteError('no QIEDEX route from QIE to this token');

    const [feed, stable, symbol, decimals] = await Promise.all([
      chain.read<string>(o.router, routerAbi, 'feedOf', [req.tokenOut], tag),
      chain.read<boolean>(o.router, routerAbi, 'isStable', [req.tokenOut], tag),
      chain.read<string>(req.tokenOut, erc20Abi, 'symbol', [], tag),
      chain.read<number>(req.tokenOut, erc20Abi, 'decimals', [], tag),
    ]);
    const priced = stable === true || (feed !== null && BigInt(feed) !== 0n);

    const deadline = Math.floor(o.nowSeconds?.() ?? Date.now() / 1000) + o.limits.deadlineSeconds;
    const encode = (g: Guard) => encodeFunctionData({ abi: routerAbi, functionName: 'buy', args: [path as `0x${string}`[], g, from as `0x${string}`, BigInt(deadline)] });

    let { measured, refusal } = await this.measure(chain, tag, from, encode(measuringGuard(priced, o.limits)), req.amountIn);
    // A feed older than the router accepts says nothing about the token, yet it would refuse every swap until QIE
    // updates the feed (the QIE/USD feed has gone a day without one). With the fallback on, the swap is guarded like an
    // unpriced token instead: trial sale on, oracle check off, and the quote says why.
    let oracleStale: Quote['oracleStale'] = null;
    let checked = priced;
    if (priced && o.limits.staleOracleFallback && refusal?.error === 'OracleStale') {
      oracleStale = { feed: refusal.args[0] ?? '', ageSeconds: Number(refusal.args[1] ?? 0), maxAgeSeconds: o.limits.maxOracleAgeSeconds };
      checked = false;
      ({ measured, refusal } = await this.measure(chain, tag, from, encode(measuringGuard(false, o.limits)), req.amountIn));
    }
    const { guard, ack } = chooseGuard(measured, checked, poolQuote, o.limits);
    const data = encode(guard);
    const cap = BigInt(o.limits.gasLimit);
    const run = o.preview ?? simulateOnFork;
    const preview = await run(lease, { from, to: o.router, data, value: req.amountIn, gas: cap, assumeFunded: false }, o.engine);
    const gas = signedGas(preview, cap, o.limits.gasMarginBps);

    return {
      block: preview.block,
      router: o.router,
      path,
      amountIn: req.amountIn.toString(),
      priced,
      poolQuote: poolQuote.toString(),
      token: tokenOut(symbol, decimals),
      measured: measured && { ...measured, delivered: measured.delivered.toString() },
      refusal,
      guard: { ...guard, minOut: guard.minOut.toString() },
      ack,
      oracleStale,
      deadline,
      tx: { chainId: o.mainnet.chainId, from, to: o.router, data, value: toHex(req.amountIn), gas: toHex(gas) },
      preview,
    };
  }

  /** The buy with permissive limits, as an eth_call where `from` can pay; a router refusal is an answer, not an error. */
  private async measure(chain: Chain, tag: Hex, from: string, data: Hex, value: bigint): Promise<{ measured: Measured | null; refusal: Refusal | null }> {
    const overrides = { [from]: { balance: toHex(value + this.o.measureFundingWei) } };
    try {
      const out = await chain.call<Hex>('eth_call', [{ from, to: this.o.router, data, value: toHex(value) }, tag, overrides]);
      const r = decodeFunctionResult({ abi: routerAbi, functionName: 'buy', data: out });
      return { measured: { delivered: r.delivered, buyTaxBps: r.buyTaxBps, sellTaxBps: r.sellTaxBps, oracleDevBps: r.oracleDevBps }, refusal: null };
    } catch (err) {
      if (!(err instanceof RpcError) || err.code === undefined) throw err;
      return { measured: null, refusal: decodeRefusal(err.data) };
    }
  }
}

/**
 * Gas limit for the call the user signs: the preview's gas plus a margin, never above the previewed limit. QIE bills
 * about half the limit when a call uses less, so a fixed limit made every swap pay for gas it did not run (ADR 0028).
 * The margin covers refunds counted in `gasUsed` and gas kept back by calls inside the swap. A preview that failed or
 * has no gas figure keeps the previewed limit.
 */
export function signedGas(preview: Pick<Preview, 'success' | 'gasUsed'>, cap: bigint, marginBps: number): bigint {
  if (!preview.success || preview.gasUsed === null || !/^[0-9]+$/.test(preview.gasUsed)) return cap;
  const used = BigInt(preview.gasUsed);
  if (used === 0n) return cap;
  const withMargin = (used * BigInt(10_000 + marginBps) + 9_999n) / 10_000n;
  return withMargin < cap ? withMargin : cap;
}

/** Names a KawalRouter custom error; anything else (a token's own revert) is reported as raw bytes. */
export function decodeRefusal(data: string | undefined): Refusal {
  if (!data || data === '0x') return { error: 'Reverted', args: [] };
  try {
    const r = decodeErrorResult({ abi: routerAbi, data: data as Hex });
    return { error: r.errorName, args: (r.args ?? []).map((a) => String(a)) };
  } catch {
    return { error: 'Reverted', args: [data.slice(0, 2 + 4 * 2)] };
  }
}
