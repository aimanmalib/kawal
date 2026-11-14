// Static facts about a token at block N (PRD 4.6 step 3): verification, metadata, owner and owner powers
// (R13), proxy slots (R14), largest holders other than the pool and dead addresses, and the share of the
// pool's LP tokens that is burned. Every read fails soft to null.
import type { Hex } from 'viem';
import type { Rules } from '../config.js';
import { erc20Abi } from '../engine/abi.js';
import type { Chain } from '../engine/chain.js';
import { ownerPowersOf, proxyTargetOf } from '../rules/facts.js';

export interface TokenSource {
  get(address: string): Promise<{ verified: boolean } | null>;
  holders?(token: string): Promise<{ address: string; value: bigint }[] | null>;
}

export interface StaticFacts {
  verified: boolean | null;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  totalSupply: string | null;
  owner: string | null;
  ownerPowers: string[];
  proxyTarget: string | null;
  /** Largest holders other than the pool and dead addresses, share of supply in basis points. */
  topHolders: { address: string; bps: number }[] | null;
  /** Share of the pool's LP supply held by dead addresses, basis points; null without a pool. */
  lpBurnedBps: number | null;
}

const lc = (a: string) => a.toLowerCase();
const bps = (part: bigint, whole: bigint) => (whole > 0n ? Number((part * 10_000n) / whole) : 0);
// Metadata strings come from the token itself: kept short and plain so nothing odd reaches a page or a log.
const clean = (s: string | null) => (s === null ? null : [...s].filter((c) => c >= ' ' && c !== '\u007f').join('').slice(0, 64));

export async function staticFacts(
  chain: Chain,
  token: string,
  pair: string | null,
  o: { rules: Rules; dead: string[]; topHolders: number; source?: TokenSource },
  tag: Hex,
): Promise<StaticFacts> {
  const t = lc(token);
  const dead = new Set(o.dead.map(lc));
  const read = <T>(fn: string) => chain.read<T>(t, erc20Abi, fn, [], tag);
  const [info, name, symbol, decimals, supply, powers, proxyTarget, holders, lpBurnedBps] = await Promise.all([
    o.source?.get(t).catch(() => null) ?? Promise.resolve(null),
    read<string>('name'),
    read<string>('symbol'),
    read<number>('decimals'),
    read<bigint>('totalSupply'),
    ownerPowersOf(chain, t, o.rules, tag),
    proxyTargetOf(chain, t, o.rules, tag),
    o.source?.holders?.(t).catch(() => null) ?? Promise.resolve(null),
    pair ? lpBurned(chain, pair, [...dead], tag) : Promise.resolve(null),
  ]);
  const skip = new Set([...dead, ...(pair ? [lc(pair)] : [])]);
  const topHolders =
    holders && supply
      ? holders
          .filter((h) => !skip.has(lc(h.address)))
          .sort((a, b) => (b.value > a.value ? 1 : b.value < a.value ? -1 : 0))
          .slice(0, o.topHolders)
          .map((h) => ({ address: lc(h.address), bps: bps(h.value, supply) }))
      : null;
  return {
    verified: info?.verified ?? null,
    name: clean(name),
    symbol: clean(symbol),
    decimals: decimals === null ? null : Number(decimals),
    totalSupply: supply === null ? null : supply.toString(),
    owner: powers.owner,
    ownerPowers: powers.owner ? powers.functions : [],
    proxyTarget,
    topHolders,
    lpBurnedBps,
  };
}

async function lpBurned(chain: Chain, pair: string, dead: string[], tag: Hex): Promise<number | null> {
  const supply = await chain.read<bigint>(pair, erc20Abi, 'totalSupply', [], tag);
  if (!supply) return null;
  const held = await Promise.all(dead.map((d) => chain.read<bigint>(pair, erc20Abi, 'balanceOf', [d], tag)));
  return bps(held.reduce<bigint>((s, v) => s + (v ?? 0n), 0n), supply);
}
