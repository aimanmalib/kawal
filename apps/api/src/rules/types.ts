// Shapes for the warning rules (PRD 4.5, config/rules.json). A warning carries no text: the HTTP layer
// translates `rules.<id>.title|detail` with `params` for the caller's language.
import type { Level, RuleId } from '../config.js';

export interface Warning {
  id: RuleId;
  level: Level;
  /** The address the warning is about (token, spender, recipient or target), when there is one. */
  subject: string | null;
  params: Record<string, string | number>;
}

/** Facts read from the fork at block N in addition to the preview itself. Missing facts never fire a rule. */
export interface RuleFacts {
  nowSeconds: number;
  /** QIE sent with the transaction, in wei. */
  value: bigint;
  target: {
    address: string;
    hasCode: boolean;
    verified: boolean | null;
    createdAt: number | null;
    /** Implementation or beacon address found in an EIP-1967 slot. */
    proxyTarget: string | null;
  } | null;
  /** Addresses that receive QIE or tokens from the sender, with their state at block N. */
  recipients: { address: string; nonce: number; hasCode: boolean; balance: bigint }[];
  /** Tokens whose code holds owner-power selectors and whose owner() is not zero. */
  ownerPowers: { token: string; owner: string; functions: string[] }[];
  /** Value of each token's main pool in QIE wei (2 × the quote side); null pair = no pool found. */
  liquidity: { token: string; pair: string | null; qieWei: bigint }[];
  /** From the token check (PRD 4.6), when the caller ran one. */
  sellChecks?: { token: string; sellable: boolean; reason: string | null }[];
  /** Chain head when the user is about to sign (the /swap flow). */
  currentBlock?: number;
}

/** Facts for a preview that never reached the fork (rejected or limited mode): only R10 can fire. */
export function emptyFacts(nowSeconds: number, value: bigint): RuleFacts {
  return { nowSeconds, value, target: null, recipients: [], ownerPowers: [], liquidity: [] };
}
