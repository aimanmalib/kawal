// The rules engine (PRD 4.5): a pure function from a preview plus facts read at block N to warnings.
// Levels and thresholds come from config/rules.json; nothing here holds a number a user might want changed.
import type { Level, Rules } from '../config.js';
import type { Preview } from '../engine/preview.js';
import { oraclePriceGap } from './price.js';
import { measuredTaxes } from './tax.js';
import type { RuleFacts, Warning } from './types.js';

const RANK: Record<Level, number> = { info: 0, caution: 1, danger: 2 };

function stepped(base: Level, steps: { minBps: number; level: Level }[], bps: number): Level {
  let level = base;
  for (const s of steps) if (bps >= s.minBps && RANK[s.level] > RANK[level]) level = s.level;
  return level;
}

const percent = (bps: number) => (bps / 100).toFixed(2).replace(/\.?0+$/, '');

export function evaluate(p: Preview, f: RuleFacts, rules: Rules, router: string): Warning[] {
  const out: Warning[] = [];
  const name = (a: string) => p.names[a.toLowerCase()] ?? a;
  const push = (id: Warning['id'], level: Level, subject: string | null, params: Warning['params'] = {}) =>
    out.push({ id, level, subject, params });

  // R10: the transaction fails.
  if (!p.success) push('R10', rules.R10.level, p.to, { reason: p.revertReason ?? 'reverted' });

  // R01–R04: approvals granted by this transaction.
  const unlimitedMin = BigInt(rules.R01.unlimitedMin);
  for (const a of p.approvals) {
    if (!a.approved) continue;
    const r02 = !a.spenderHasCode;
    const r04 = a.spenderHasCode && a.spenderVerified === false;
    const params = { token: name(a.token), spender: name(a.spender), operator: name(a.spender) };
    if (a.kind === 'erc20' && a.amount !== null && BigInt(a.amount) >= unlimitedMin) {
      push('R01', r02 || r04 ? rules.R01.escalatedLevel : rules.R01.level, a.spender, params);
    }
    if (r02) push('R02', rules.R02.level, a.spender, params);
    if (a.kind === 'operator') push('R03', rules.R03.level, a.spender, params);
    if (r04) push('R04', rules.R04.level, a.spender, params);
  }

  // R05: a recipient that has never been used.
  for (const r of f.recipients.slice(0, rules.R05.maxRecipients)) {
    if (r.nonce === 0 && !r.hasCode && r.balance === 0n) push('R05', rules.R05.level, r.address, { address: name(r.address) });
  }

  const t = f.target;
  // R06: a target contract younger than maxAgeSeconds.
  if (t?.hasCode && t.createdAt !== null) {
    const age = f.nowSeconds - t.createdAt;
    if (age >= 0 && age < rules.R06.maxAgeSeconds) push('R06', rules.R06.level, t.address, { address: name(t.address), hours: Math.floor(age / 3600) });
  }

  // R07: transfer tax measured in this preview.
  for (const tax of measuredTaxes(p, router)) {
    push('R07', stepped(rules.R07.level, rules.R07.steps, tax.bps), tax.token, { token: name(tax.token), percent: percent(tax.bps) });
  }

  // R08: execution price worse than the oracle's fair value.
  const gap = oraclePriceGap(p);
  if (p.success && gap && gap.bps >= rules.R08.minBps) {
    push('R08', stepped(rules.R08.level, rules.R08.steps, gap.bps), null, { percent: percent(gap.bps) });
  }

  // R09: the oracle price shown is older than maxAgeSeconds (only when a price was used).
  const priced = Object.values(p.usd.tokens).length > 0 || f.value > 0n;
  if (priced && p.usd.qie && p.usd.qie.ageSeconds > rules.R09.maxAgeSeconds) {
    push('R09', rules.R09.level, p.usd.qie.feed, { minutes: Math.floor(p.usd.qie.ageSeconds / 60) });
  }

  // R11: QIE sent to a contract whose source is not verified.
  if (p.success && t?.hasCode && f.value > 0n && t.verified === false) push('R11', rules.R11.level, t.address, { address: name(t.address) });

  // R12: the token check could not sell.
  for (const c of f.sellChecks ?? []) {
    if (!c.sellable) push('R12', rules.R12.level, c.token, { token: name(c.token), reason: c.reason ?? 'reverted' });
  }

  // R13: tokens with an owner and owner-power functions.
  for (const o of f.ownerPowers.slice(0, rules.R13.maxTokens)) {
    push('R13', rules.R13.level, o.token, { token: name(o.token), functions: o.functions.join(', ') });
  }

  // R14: the target is an EIP-1967 proxy.
  if (t?.proxyTarget) push('R14', rules.R14.level, t.address, { address: name(t.address), implementation: name(t.proxyTarget) });

  // R15: the main pool of a token holds less than the configured value.
  const minWei = BigInt(rules.R15.minLiquidityQie) * 10n ** 18n;
  for (const l of f.liquidity.slice(0, rules.R15.maxTokens)) {
    if (l.qieWei < minWei) {
      push('R15', rules.R15.level, l.token, { token: name(l.token), liquidity: (l.qieWei / 10n ** 18n).toString(), minimum: rules.R15.minLiquidityQie });
    }
  }

  // R16: the preview is too old to sign against.
  if (f.currentBlock !== undefined) {
    const behind = f.currentBlock - p.block;
    if (behind > rules.R16.maxBlocksBehind) push('R16', rules.R16.level, null, { blocks: behind });
  }

  return out.sort((a, b) => RANK[b.level] - RANK[a.level] || a.id.localeCompare(b.id));
}
