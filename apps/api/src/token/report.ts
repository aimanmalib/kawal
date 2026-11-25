// The token report (PRD 4.6 step 4): facts, the round trip and a verdict, with a deterministic hash.
// Verdict 3 = buying or selling failed (a failed buy is named as such: nothing could be sold) or a tax at or above `severeTaxBps`; 2 = a tax at or above `cautionTaxBps`,
// owner powers (R13), the largest non-pool holder above `topHolderBps`, source not verified, or an empty pool; 1 otherwise.
// Empty pool (decision 0040): the router quoted 0 tokens for the buy, so the pool's reserves, not the token's code, stopped
// the trip. That says nothing about selling, so it is not verdict 3.
// Every reason is a code with numbers; the HTTP layer words it. No moral labels.
import { keccak256, stringToHex } from 'viem';
import type { Limits } from '../config.js';
import type { RoundTrip } from './roundtrip.js';
import type { StaticFacts } from './static.js';

export type Verdict = 1 | 2 | 3;
export type ReasonCode = 'buyFailed' | 'sellFailed' | 'severeTax' | 'tax' | 'ownerPowers' | 'topHolder' | 'unverified' | 'noPool' | 'emptyPool';

export interface Reason {
  code: ReasonCode;
  params: Record<string, string | number>;
}

export interface TokenReport {
  token: string;
  chainId: number;
  block: number;
  route: { pair: string; path: string[]; amountInWei: string } | null;
  trip: RoundTrip | null;
  facts: StaticFacts;
  /** Highest of the buy, transfer and sell taxes, basis points; null when no leg measured one. */
  maxTaxBps: number | null;
  verdict: Verdict;
  reasons: Reason[];
}

type Thresholds = Limits['tokenCheck']['verdict'];
const percent = (bps: number) => (bps / 100).toFixed(2);

export function judge(trip: RoundTrip | null, facts: StaticFacts, t: Thresholds): { verdict: Verdict; reasons: Reason[]; maxTaxBps: number | null } {
  const reasons: Reason[] = [];
  const taxes = trip ? [trip.buy, trip.transfer, trip.sell].map((l) => l?.taxBps ?? null).filter((v): v is number => v !== null) : [];
  const maxTaxBps = taxes.length ? Math.max(...taxes) : null;

  if (!trip) reasons.push({ code: 'noPool', params: {} });
  if (trip && !trip.buy.ok && trip.buy.expected === '0') reasons.push({ code: 'emptyPool', params: {} });
  else if (trip && !trip.buy.ok) reasons.push({ code: 'buyFailed', params: { reason: trip.buy.reason ?? 'reverted' } });
  else if (trip && !trip.sellable) reasons.push({ code: 'sellFailed', params: { reason: (trip.sell ?? trip.buy).reason ?? 'reverted' } });
  if (maxTaxBps !== null && maxTaxBps >= t.severeTaxBps) reasons.push({ code: 'severeTax', params: { percent: percent(maxTaxBps) } });
  else if (maxTaxBps !== null && maxTaxBps >= t.cautionTaxBps) reasons.push({ code: 'tax', params: { percent: percent(maxTaxBps) } });
  if (facts.owner && facts.ownerPowers.length) reasons.push({ code: 'ownerPowers', params: { functions: facts.ownerPowers.join(', ') } });
  const top = facts.topHolders?.[0];
  if (top && top.bps > t.topHolderBps) reasons.push({ code: 'topHolder', params: { holder: top.address, percent: percent(top.bps) } });
  if (facts.verified === false) reasons.push({ code: 'unverified', params: {} });

  const has = (c: ReasonCode) => reasons.some((r) => r.code === c);
  const verdict: Verdict = has('buyFailed') || has('sellFailed') || has('severeTax') ? 3 : reasons.some((r) => r.code !== 'noPool') ? 2 : 1;
  return { verdict, reasons, maxTaxBps };
}

/** JSON with object keys sorted at every depth; the input holds no bigint (amounts are decimal strings). */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const entries = Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${canonicalJson(x)}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** keccak256 of the canonical report: the same facts at the same block always give the same hash. */
export function reportHash(r: TokenReport): `0x${string}` {
  return keccak256(stringToHex(canonicalJson(r)));
}
