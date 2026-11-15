// R01–R04 for one live approval (PRD 4.5). Shared by the preview (approvals a transaction grants) and the
// approvals page (approvals an owner holds now). Missing facts (null) never fire a rule.
import type { Rules } from '../config.js';
import type { Warning } from './types.js';

export interface ApprovalFacts {
  kind: 'erc20' | 'erc721' | 'operator';
  spender: string;
  /** ERC-20 allowance in token units; null for operators or when unknown. */
  amount: bigint | null;
  spenderHasCode: boolean | null;
  spenderVerified: boolean | null;
}

export function approvalWarnings(a: ApprovalFacts, rules: Rules, params: Warning['params']): Warning[] {
  const out: Warning[] = [];
  const r02 = a.spenderHasCode === false;
  const r04 = a.spenderHasCode === true && a.spenderVerified === false;
  if (a.kind === 'erc20' && a.amount !== null && a.amount >= BigInt(rules.R01.unlimitedMin)) {
    out.push({ id: 'R01', level: r02 || r04 ? rules.R01.escalatedLevel : rules.R01.level, subject: a.spender, params });
  }
  if (r02) out.push({ id: 'R02', level: rules.R02.level, subject: a.spender, params });
  if (a.kind === 'operator') out.push({ id: 'R03', level: rules.R03.level, subject: a.spender, params });
  if (r04) out.push({ id: 'R04', level: rules.R04.level, subject: a.spender, params });
  return out;
}
