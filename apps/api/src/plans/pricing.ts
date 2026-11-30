// config/pricing.json (decisions 0060 and 0069): the plans, the token they are paid in and the period. A plan's id on
// KawalPlans is its index in `plans`. loadConfig checks the file against config/mainnet.json and the English words.
import { z } from 'zod';
import type { Messages } from '../config.js';

const positiveInt = z.number().int().positive();

export const pricingSchema = z.object({
  _note: z.string().optional(),
  currency: z.string().min(1),
  /** Key of config/mainnet.json `tokens`: the token plans are paid in (its symbol is `currency`). */
  token: z.string().min(1),
  period: z.string().min(1),
  /** One paid period in days, the same as KawalPlans'. */
  periodDays: positiveInt,
  plans: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z][a-zA-Z0-9]*$/),
        /** Whole tokens; 0 = free. */
        price: z.number().nonnegative(),
        limitsTimes: positiveInt,
        for: z.string().min(1),
        adds: z.string().min(1).optional(),
      }),
    )
    .min(1),
});

export type Pricing = z.infer<typeof pricingSchema>;

/** A price in whole tokens (`25`, `2.5`) in base units; null when it has more decimals than the token. */
export function baseUnits(price: number, decimals: number): bigint | null {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(price));
  if (!m || (m[2] ?? '').length > decimals) return null;
  return BigInt(m[1]! + (m[2] ?? '').padEnd(decimals, '0'));
}

/** What is wrong with the file against the tokens it can be paid in and the English words; empty when nothing. */
export function pricingProblems(pricing: Pricing, tokens: Record<string, { symbol: string; decimals: number }>, en: Messages): string[] {
  const token = tokens[pricing.token];
  if (token?.symbol !== pricing.currency) return [`pricing.json token: "${pricing.token}" must be a mainnet.json token whose symbol is ${pricing.currency}`];
  const items = ((en.web as Messages | undefined)?.plans as Messages | undefined)?.items as Messages | undefined;
  const out: string[] = [];
  for (const [i, p] of pricing.plans.entries()) {
    if (pricing.plans.findIndex((q) => q.id === p.id) !== i) out.push(`pricing.json plans: "${p.id}" appears twice`);
    if (baseUnits(p.price, token.decimals) === null) out.push(`pricing.json plans.${i}.price: ${p.price} has more decimals than ${token.symbol} (${token.decimals})`);
    for (const part of ['name', 'for', 'adds']) {
      if (typeof (items?.[p.id] as Messages | undefined)?.[part] !== 'string') out.push(`i18n/en.json: missing web.plans.items.${p.id}.${part}`);
    }
  }
  return out;
}
