// GET /v1/plans (decision 0069): the plans of config/pricing.json, each price in whole tokens and in base units,
// the period, the token they are paid in, the treasury and the KawalPlans address (null until it is deployed).
// A plan's id on chain is its index in the file. The words come from config/i18n in the caller's language.
import type { Config } from '../config.js';
import type { Translate } from '../i18n.js';
import { baseUnits } from './pricing.js';

export interface CatalogPlan {
  /** The plan's id on KawalPlans: its index in config/pricing.json. */
  planId: number;
  id: string;
  name: string;
  for: string;
  adds: string;
  /** Whole tokens. */
  price: number;
  /** The same price in the token's base units, as a decimal string. */
  priceBaseUnits: string;
  limitsTimes: number;
  paid: boolean;
}

export function plansCatalog(config: Config, t: Translate) {
  const { pricing, mainnet } = config;
  const token = mainnet.tokens[pricing.token]!;
  const plans: CatalogPlan[] = pricing.plans.map((p, planId) => ({
    planId,
    id: p.id,
    name: t(`web.plans.items.${p.id}.name`),
    for: t(`web.plans.items.${p.id}.for`),
    adds: t(`web.plans.items.${p.id}.adds`),
    price: p.price,
    priceBaseUnits: String(baseUnits(p.price, token.decimals)),
    limitsTimes: p.limitsTimes,
    paid: p.price > 0,
  }));
  return {
    chainId: mainnet.chainId,
    deployed: mainnet.kawal.plans !== null,
    contract: mainnet.kawal.plans,
    treasury: mainnet.kawal.plansTreasury,
    token: { address: token.address, symbol: token.symbol, decimals: token.decimals },
    period: { days: pricing.periodDays, seconds: pricing.periodDays * 86_400 },
    plans,
  };
}
