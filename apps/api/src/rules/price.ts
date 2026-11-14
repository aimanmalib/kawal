// Rule R08: how much worse the trade's execution price is than fair value from the QIE Oracle. Only trades
// whose every leg has an oracle or stable price are judged; a leg priced from the pool itself is skipped,
// because a pool price cannot be checked against the same pool.
import type { Preview } from '../engine/preview.js';

export interface PriceGap {
  /** USD value the sender gave up and received (gas excluded). */
  outUsd: number;
  inUsd: number;
  /** (out − in) / out × 10 000; positive = the sender receives less than fair value. */
  bps: number;
}

export function oraclePriceGap(p: Preview): PriceGap | null {
  const from = p.from.toLowerCase();
  let outUsd = 0;
  let inUsd = 0;
  const add = (usd: number) => (usd < 0 ? (outUsd -= usd) : (inUsd += usd));

  const sender = p.native.find((n) => n.address === from);
  if (sender) {
    const moved = BigInt(sender.delta) + BigInt(sender.gasCost ?? '0');
    if (moved !== 0n) {
      if (!p.usd.qie) return null;
      add((Number(moved) / 1e18) * p.usd.qie.price);
    }
  }
  for (const t of p.tokens) {
    const delta = BigInt(t.delta);
    if (delta === 0n) continue;
    const price = p.usd.tokens[t.token];
    if (!price || price.source === 'pair' || t.decimals === null) return null;
    add((Number(delta) / 10 ** t.decimals) * price.price);
  }
  if (outUsd <= 0 || inUsd <= 0) return null;
  return { outUsd, inUsd, bps: Math.floor(((outUsd - inUsd) / outUsd) * 10_000) };
}
