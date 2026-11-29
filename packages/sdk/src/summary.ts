// Turns a preview into the plain lines the modal shows. Pure (no DOM) so it is tested directly and
// can be reused by integrators that draw their own dialog.
import { formatUnits } from 'viem';
import type { MessageKey } from './i18n/index.js';
import type { Level, Preview } from './types.js';

type T = (key: MessageKey, params?: Record<string, string | number>) => string;

export interface SummaryLine {
  text: string;
  tone: 'in' | 'out' | 'neutral';
  /** A signed amount (shown in a monospace font) rather than a sentence. */
  amount: boolean;
}

export interface Summary {
  headline: string;
  failed: boolean;
  limited: boolean;
  changes: SummaryLine[];
  warnings: { level: Level; label: string; title: string; detail: string }[];
}

const short = (a: string) => (a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

function signed(delta: string, decimals: number | null, symbol: string): SummaryLine {
  const n = BigInt(delta);
  const abs = n < 0n ? -n : n;
  const amount = decimals === null ? abs.toString() : formatUnits(abs, decimals);
  return { text: `${n < 0n ? '−' : '+'}${amount} ${symbol}`, tone: n < 0n ? 'out' : 'in', amount: true };
}

export function summarize(p: Preview, t: T): Summary {
  const failed = !p.success;
  const headline = failed ? t('willFail', { block: p.block, reason: p.revertReason ?? t('unknownReason') }) : t('willSucceed', { block: p.block });
  const me = p.from.toLowerCase();
  // The API names the addresses it knows (listed tokens, QIEDEX, Kawal's contracts); others stay shortened.
  const names = (typeof p.names === 'object' && p.names !== null ? p.names : {}) as Record<string, unknown>;
  const label = (address: string) => {
    const name = names[address.toLowerCase()];
    return typeof name === 'string' && name ? name : short(address);
  };
  const changes: SummaryLine[] = [];
  for (const n of p.native) {
    if (n.address.toLowerCase() === me && BigInt(n.delta) !== 0n) changes.push(signed(n.delta, 18, 'QIE'));
  }
  for (const tk of p.tokens) {
    if (BigInt(tk.delta) !== 0n) changes.push(signed(tk.delta, tk.decimals, tk.symbol ?? label(tk.token)));
  }
  for (const a of p.approvals) {
    const key: MessageKey = !a.approved ? 'approvalRemoved' : a.unlimited ? 'approvalUnlimited' : 'approvalSet';
    changes.push({ text: t(key, { token: label(a.token), spender: label(a.spender) }), tone: a.approved ? 'out' : 'neutral', amount: false });
  }
  const warnings = p.warnings.map((w) => ({ level: w.level, label: t(`level.${w.level}`), title: w.title, detail: w.detail }));
  return { headline, failed, limited: p.mode === 'limited', changes, warnings };
}
