// The limits a guarded buy enforces (PRD 4.10), chosen from what the same call measured on a fork. Pure: the
// quote service measures, this file decides. Every number comes from limits.json `swap`.
import type { Limits } from '../config.js';

export type SwapLimits = Limits['swap'];

export interface Guard {
  minOut: bigint;
  maxTaxBps: number;
  maxOracleDevBps: number;
  probeBps: number;
  maxOracleAge: number;
}

/** What KawalRouter returned when the call ran with permissive limits on the fork. */
export interface Measured {
  delivered: bigint;
  buyTaxBps: number;
  sellTaxBps: number;
  oracleDevBps: number;
}

export const BPS = 10_000;
/** `maxOracleDevBps` value that turns the oracle check off in KawalRouter. */
export const ORACLE_OFF = 10_000;

/** Probe only tokens the router cannot price: a token with a feed or a stable price needs no trial sell. */
export function defaultProbe(priced: boolean, l: SwapLimits): number {
  return priced ? 0 : l.probeBps;
}

/** Limits for the measuring run: nothing is refused except what the router refuses on its own. */
export function measuringGuard(priced: boolean, l: SwapLimits): Guard {
  // 9999 keeps the oracle check on, so the router reports the deviation, without refusing any realistic one.
  return { minOut: 0n, maxTaxBps: BPS, maxOracleDevBps: priced ? ORACLE_OFF - 1 : ORACLE_OFF, probeBps: defaultProbe(priced, l), maxOracleAge: l.maxOracleAgeSeconds };
}

export interface Choice {
  guard: Guard;
  /** Set when the user must confirm the pool price is well under the oracle price before signing. */
  ack: 'oracle-deviation' | null;
}

/**
 * PRD 4.10: minOut = delivered × (1 − slip); maxTaxBps = measured tax + margin (capped); oracle limit 300 bps
 * while the measured deviation is ≤ 200 bps, else deviation + 100 with an acknowledgement; off when unpriced.
 * When the measuring run was refused (`m` null) the floor comes from the pool quote and the tax allowance
 * starts from zero, so the signed call is refused for the same reason the preview shows.
 */
export function chooseGuard(m: Measured | null, priced: boolean, poolQuote: bigint, l: SwapLimits): Choice {
  const out = m ? m.delivered : poolQuote;
  const minOut = (out * BigInt(BPS - l.slipBps)) / BigInt(BPS);
  const tax = m ? Math.max(m.buyTaxBps, m.sellTaxBps) : 0;
  const maxTaxBps = Math.min(tax + l.taxMarginBps, l.maxTaxBps, BPS);
  let maxOracleDevBps = ORACLE_OFF;
  let ack: Choice['ack'] = null;
  if (priced) {
    const dev = m?.oracleDevBps ?? 0;
    if (dev <= l.oracleQuietBps) {
      maxOracleDevBps = l.oracleQuietMaxBps;
    } else {
      maxOracleDevBps = Math.min(dev + l.oracleMarginBps, ORACLE_OFF - 1);
      ack = 'oracle-deviation';
    }
  }
  return { guard: { minOut, maxTaxBps, maxOracleDevBps, probeBps: defaultProbe(priced, l), maxOracleAge: l.maxOracleAgeSeconds }, ack };
}
