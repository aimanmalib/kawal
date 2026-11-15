// QIELend position from raw reads (PRD 4.9), pure so it is tested from recorded values. USD sums use the
// lending oracle's prices (the same ones the comptroller uses for liquidation), not the QIE Oracle feeds.
// Health = collateral (supplied × collateral factor, entered markets only) ÷ borrowed; below 1 the account
// can be liquidated. The page's "if QIE moves X%" slider needs only the four `scenario` sums: markets whose
// underlying is WQIE move with QIE, the rest stay put.
import type { LendMarketRaw, LendRaw } from './reader.js';

export interface LendMarket {
  id: string;
  market: string;
  symbol: string;
  decimals: number;
  entered: boolean;
  /** Decimal strings in underlying base units. */
  supplied: string;
  borrowed: string;
  suppliedUsd: number | null;
  borrowedUsd: number | null;
  collateralFactorBps: number;
  priceUsd: number | null;
  /** Value moves with the QIE price. */
  movesWithQie: boolean;
}

export interface LendReport {
  account: string;
  block: number;
  /** Any supply or borrow in a configured market. */
  active: boolean;
  markets: LendMarket[];
  suppliedUsd: number;
  borrowedUsd: number;
  collateralUsd: number;
  /** Null when nothing is borrowed (health is unbounded) or a price with a position is unreadable. */
  health: number | null;
  /** The comptroller's own answer, USD. */
  liquidityUsd: number | null;
  shortfallUsd: number | null;
  qiePriceUsd: number | null;
  /** QIE price at which health reaches 1, all else equal; null when QIE moves cannot cause it. */
  liquidationQiePrice: number | null;
  scenario: { collateralQie: number; collateralOther: number; borrowQie: number; borrowOther: number };
  /** A market with a position had no price; sums leave it out. */
  partial: boolean;
}

const E18 = 10n ** 18n;
const usd = (x: bigint) => Number(x) / 1e18;
const value = (amount: bigint, price: bigint) => (amount * price) / E18;

export function lendReport(raw: LendRaw, qieToken: string): LendReport {
  const s = { collateralQie: 0, collateralOther: 0, borrowQie: 0, borrowOther: 0 };
  let supplied = 0;
  let partial = false;
  let qiePriceUsd: number | null = null;
  const markets = raw.markets.map((m: LendMarketRaw): LendMarket => {
    const qie = m.underlying === qieToken;
    const priceUsd = m.price === null ? null : usd(m.price) / 10 ** (18 - m.decimals);
    if (qie && priceUsd !== null) qiePriceUsd = priceUsd;
    const sUsd = m.price === null ? null : usd(value(m.supplied, m.price));
    const bUsd = m.price === null ? null : usd(value(m.borrowed, m.price));
    if (m.price === null && (m.supplied > 0n || m.borrowed > 0n)) partial = true;
    if (sUsd !== null && bUsd !== null) {
      supplied += sUsd;
      const coll = m.entered ? usd(value(value(m.supplied, m.price!), m.collateralFactor)) : 0;
      if (qie) {
        s.collateralQie += coll;
        s.borrowQie += bUsd;
      } else {
        s.collateralOther += coll;
        s.borrowOther += bUsd;
      }
    }
    return {
      id: m.id, market: m.market, symbol: m.symbol, decimals: m.decimals, entered: m.entered,
      supplied: m.supplied.toString(), borrowed: m.borrowed.toString(), suppliedUsd: sUsd, borrowedUsd: bUsd,
      collateralFactorBps: Number((m.collateralFactor * 10_000n) / E18), priceUsd, movesWithQie: qie,
    };
  });
  const borrowed = s.borrowQie + s.borrowOther;
  const collateral = s.collateralQie + s.collateralOther;
  return {
    account: raw.account.toLowerCase(),
    block: raw.block,
    active: raw.markets.some((m) => m.supplied > 0n || m.borrowed > 0n),
    markets,
    suppliedUsd: supplied,
    borrowedUsd: borrowed,
    collateralUsd: collateral,
    health: borrowed > 0 && !partial ? collateral / borrowed : null,
    liquidityUsd: raw.liquidity === null ? null : usd(raw.liquidity),
    shortfallUsd: raw.shortfall === null ? null : usd(raw.shortfall),
    qiePriceUsd,
    liquidationQiePrice: partial ? null : liquidationPrice(s, qiePriceUsd),
    scenario: s,
    partial,
  };
}

/** Solves collateralOther + k·collateralQie = borrowOther + k·borrowQie for the QIE price multiplier k. */
export function liquidationPrice(s: LendReport['scenario'], qiePrice: number | null): number | null {
  if (qiePrice === null) return null;
  const den = s.collateralQie - s.borrowQie;
  if (den === 0) return null;
  const k = (s.borrowOther - s.collateralOther) / den;
  return k > 0 && Number.isFinite(k) ? k * qiePrice : null;
}
