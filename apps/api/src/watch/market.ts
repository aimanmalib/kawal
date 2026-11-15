// Market-wide alerts for the global feed (PRD 4.8): A5 when QIEDEX's QIE price (selling `dexProbeWei` WQIE
// for the configured stable) is more than `oracleDevBps` away from the QIE Oracle, A6 when an oracle feed's
// last update is older than `oracleMaxAgeSeconds`. Each fires once when the condition starts; it can fire
// again only after the condition has cleared (the on/off state is kept in the store).
import type { Hex } from 'viem';
import type { Limits, Mainnet } from '../config.js';
import { v2RouterAbi } from '../engine/abi.js';
import type { Chain } from '../engine/chain.js';
import { readFeed } from '../engine/usd.js';
import type { LendReport } from '../lend/health.js';
import type { NewAlert } from './store.js';

export interface MarketState {
  get(name: string): string | null;
  set(name: string, value: string): void;
}

/** Feed name → age in seconds, and the QIE oracle / QIEDEX prices (null when unreadable). */
export interface MarketReading {
  block: number;
  feeds: Record<string, number | null>;
  oracle: number | null;
  dex: number | null;
}

export async function readMarket(chain: Chain, mainnet: Mainnet, limits: Limits['watch'], block: number, nowSeconds: number): Promise<MarketReading> {
  const tag = ('0x' + block.toString(16)) as Hex;
  const feeds: Record<string, number | null> = {};
  let oracle: number | null = null;
  await Promise.all(
    Object.keys(mainnet.oracle.feeds).map(async (symbol) => {
      const f = await readFeed(chain, mainnet, symbol, tag, nowSeconds);
      feeds[symbol] = f ? f.ageSeconds : null;
      if (symbol === 'QIE' && f) oracle = f.price;
    }),
  );
  const wqie = mainnet.tokens.wqie;
  const quote = mainnet.tokens[limits.dexQuoteToken];
  let dex: number | null = null;
  if (wqie && quote) {
    const amounts = await chain.read<readonly bigint[]>(mainnet.qiedex.router, v2RouterAbi, 'getAmountsOut', [BigInt(limits.dexProbeWei), [wqie.address, quote.address]], tag);
    const out = amounts?.[amounts.length - 1];
    if (out !== undefined && out > 0n) dex = Number(out) / 10 ** quote.decimals / (Number(BigInt(limits.dexProbeWei)) / 1e18);
  }
  return { block, feeds, oracle, dex };
}

/** Turns a reading into the alerts that just started, updating the on/off state. */
export function marketAlerts(r: MarketReading, limits: Limits['watch'], state: MarketState): NewAlert[] {
  const out: NewAlert[] = [];
  const edge = (name: string, on: boolean, alert: () => NewAlert) => {
    const was = state.get(name) === '1';
    if (on && !was) out.push(alert());
    if (on !== was) state.set(name, on ? '1' : '0');
  };
  if (r.oracle !== null && r.dex !== null) {
    const devBps = Math.round((Math.abs(r.dex - r.oracle) / r.oracle) * 10_000);
    edge('A5', devBps > limits.oracleDevBps, () => ({
      subId: null, code: 'A5', block: r.block, tx: null, key: 'QIE',
      params: { dexPrice: r.dex!.toFixed(6), oraclePrice: r.oracle!.toFixed(6), devBps, limitBps: limits.oracleDevBps },
    }));
  }
  for (const [feed, age] of Object.entries(r.feeds)) {
    if (age === null) continue;
    edge(`A6:${feed}`, age > limits.oracleMaxAgeSeconds, () => ({
      subId: null, code: 'A6', block: r.block, tx: null, key: feed,
      params: { feed, ageHours: Math.floor(age / 3600), limitHours: Math.floor(limits.oracleMaxAgeSeconds / 3600) },
    }));
  }
  return out;
}

/** A3 per watched address: on when health < `lendHealthMin` or the comptroller reports a shortfall; edge-triggered like A5/A6. */
export function lendAlerts(reports: LendReport[], watched: Map<string, string[]>, limits: Limits['watch'], state: MarketState): NewAlert[] {
  const out: NewAlert[] = [];
  for (const r of reports) {
    const shortfall = r.shortfallUsd !== null && r.shortfallUsd > 0;
    const low = r.health !== null && r.health < limits.lendHealthMin;
    const name = `A3:${r.account}`;
    const was = state.get(name) === '1';
    const on = shortfall || low;
    if (on && !was) {
      for (const subId of watched.get(r.account) ?? []) {
        out.push({
          subId, code: 'A3', block: r.block, tx: null, key: r.account,
          params: {
            account: r.account, health: r.health === null ? null : r.health.toFixed(2), limit: limits.lendHealthMin.toFixed(2),
            shortfallUsd: shortfall ? r.shortfallUsd!.toFixed(2) : null, level: shortfall || (r.health ?? 2) < 1 ? 'danger' : 'caution',
          },
        });
      }
    }
    if (on !== was) state.set(name, on ? '1' : '0');
  }
  return out;
}
