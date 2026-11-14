// Transfer tax measured inside one preview (rule R07). Three readings, the largest wins:
//  1. balance vs logs: the sender's balanceOf moved less in its favour than its Transfer logs say;
//  2. fee split on the way in: the address that paid the sender (a pool, usually) also sent the same
//     token elsewhere in the same transaction, so part of what left it never arrived;
//  3. fee split on the way out: on a direct token call or a QIEDEX router call, the sender's tokens went to
//     more than one address; everything beyond the main recipient is counted as tax.
import type { Preview } from '../engine/preview.js';

export interface MeasuredTax {
  token: string;
  /** Lost amount × 10 000 / gross amount, rounded down. */
  bps: number;
  lost: bigint;
  gross: bigint;
}

interface Move {
  token: string;
  from: string;
  to: string;
  value: bigint;
}

const ZERO = '0x0000000000000000000000000000000000000000';

function moves(p: Preview): Move[] {
  const out: Move[] = [];
  for (const e of p.events) {
    if (e.name !== 'Transfer' || !e.args || e.args.value === undefined) continue;
    out.push({ token: e.address, from: String(e.args.from).toLowerCase(), to: String(e.args.to).toLowerCase(), value: BigInt(String(e.args.value)) });
  }
  return out;
}

function sum(ms: Move[]): bigint {
  return ms.reduce((a, m) => a + m.value, 0n);
}

export function measuredTaxes(p: Preview, router: string): MeasuredTax[] {
  const from = p.from.toLowerCase();
  const to = p.to?.toLowerCase() ?? null;
  const all = moves(p);
  const best = new Map<string, { lost: bigint; gross: bigint }>();
  const offer = (token: string, lost: bigint, gross: bigint) => {
    if (lost <= 0n || gross <= 0n) return;
    const cur = best.get(token);
    if (!cur || lost * cur.gross > cur.lost * gross) best.set(token, { lost, gross });
  };

  for (const row of p.tokens) {
    const difference = BigInt(row.difference);
    const logDelta = BigInt(row.logDelta);
    offer(row.token, -difference, logDelta < 0n ? -logDelta : logDelta);
  }

  const tokens = new Set(all.map((m) => m.token));
  for (const token of tokens) {
    const ofToken = all.filter((m) => m.token === token);
    const sources = new Set(ofToken.filter((m) => m.to === from && m.from !== from && m.from !== ZERO).map((m) => m.from));
    for (const s of sources) {
      const sent = ofToken.filter((m) => m.from === s);
      const total = sum(sent);
      offer(token, total - sum(sent.filter((m) => m.to === from)), total);
    }
    if (to === token || to === router.toLowerCase()) {
      const out = ofToken.filter((m) => m.from === from && m.to !== from);
      if (out.length > 1) {
        const main = out.reduce((a, m) => (m.value > a ? m.value : a), 0n);
        const total = sum(out);
        offer(token, total - main, total);
      }
    }
  }

  return [...best.entries()]
    .map(([token, { lost, gross }]) => ({ token, lost, gross, bps: Number((lost * 10_000n) / gross) }))
    .sort((a, b) => a.token.localeCompare(b.token));
}
