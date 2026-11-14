// Where a token trades on QIEDEX (PRD 4.6 step 1): its WQIE pool, else its QUSDC pool reached through
// WQIE → QUSDC. The probe size is min(maxBuyWei, maxReserveBps of the WQIE reserve on the first hop),
// scaled down further on the two-hop route so the QUSDC leg also stays within maxReserveBps of the
// token pool's QUSDC reserve.
import { zeroAddress, type Hex } from 'viem';
import type { Mainnet } from '../config.js';
import { v2FactoryAbi, v2PairAbi, v2RouterAbi } from '../engine/abi.js';
import type { Chain } from '../engine/chain.js';

export interface Route {
  /** The pool the token itself trades in. */
  pair: string;
  /** Buy path, QIE side first; the sell path is its reverse. */
  path: string[];
  /** QIE in wei spent on the probe buy. */
  amountInWei: bigint;
}

const lc = (a: string) => a.toLowerCase();

async function reserveOf(chain: Chain, pair: string, token: string, tag: Hex): Promise<bigint | null> {
  const [token0, r] = await Promise.all([
    chain.read<string>(pair, v2PairAbi, 'token0', [], tag),
    chain.read<readonly [bigint, bigint, number]>(pair, v2PairAbi, 'getReserves', [], tag),
  ]);
  if (!token0 || !r) return null;
  return lc(token0) === lc(token) ? r[0] : r[1];
}

async function pairOf(chain: Chain, m: Mainnet, a: string, b: string, tag: Hex): Promise<string | null> {
  const pair = await chain.read<string>(m.qiedex.factory, v2FactoryAbi, 'getPair', [a, b], tag);
  return pair && pair !== zeroAddress ? lc(pair) : null;
}

export async function findRoute(
  chain: Chain,
  m: Mainnet,
  token: string,
  limits: { maxBuyWei: bigint; maxReserveBps: number },
  tag: Hex,
): Promise<Route | null> {
  const wqie = lc(m.tokens.wqie!.address);
  const qusdc = m.tokens.qusdc ? lc(m.tokens.qusdc.address) : null;
  const t = lc(token);
  if (t === wqie) return null;
  const cap = (reserve: bigint) => (reserve * BigInt(limits.maxReserveBps)) / 10_000n;

  const direct = await pairOf(chain, m, t, wqie, tag);
  if (direct) {
    const [qieReserve, tokenReserve] = await Promise.all([reserveOf(chain, direct, wqie, tag), reserveOf(chain, direct, t, tag)]);
    if (qieReserve && tokenReserve) {
      const amountInWei = min(limits.maxBuyWei, cap(qieReserve));
      if (amountInWei > 0n) return { pair: direct, path: [wqie, t], amountInWei };
    }
  }
  if (!qusdc || t === qusdc) return null;
  const [hop, pool] = await Promise.all([pairOf(chain, m, wqie, qusdc, tag), pairOf(chain, m, t, qusdc, tag)]);
  if (!hop || !pool) return null;
  const [qieReserve, usdcReserve, tokenReserve] = await Promise.all([
    reserveOf(chain, hop, wqie, tag),
    reserveOf(chain, pool, qusdc, tag),
    reserveOf(chain, pool, t, tag),
  ]);
  if (!qieReserve || !usdcReserve || !tokenReserve) return null;
  let amountInWei = min(limits.maxBuyWei, cap(qieReserve));
  const firstHop = await chain.read<readonly bigint[]>(m.qiedex.router, v2RouterAbi, 'getAmountsOut', [amountInWei, [wqie, qusdc]], tag);
  if (!firstHop) return null;
  const usdcOut = firstHop[1]!;
  const usdcCap = cap(usdcReserve);
  if (usdcOut > usdcCap) amountInWei = usdcOut === 0n ? 0n : (amountInWei * usdcCap) / usdcOut;
  return amountInWei > 0n ? { pair: pool, path: [wqie, qusdc, t], amountInWei } : null;
}

const min = (a: bigint, b: bigint) => (a < b ? a : b);
