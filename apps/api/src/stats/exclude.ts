// Rows of /v1/stats that are known not to be outside use (ADR 0036). The usage database is never edited:
// each `stats.excluded` entry names a UTC day, a counter and how many of that day's requests were the
// project's own test runs or a review session, and the answer subtracts them. Nothing goes below zero; the
// answer lists what was taken out so the page can show it as "Not counted".
import type { Limits } from '../config.js';

export type Excluded = Limits['stats']['excluded'][number];
export interface UsageRow {
  day: string;
  kind: string;
  n: number;
}
export interface UsageSummary {
  rows: UsageRow[];
  tokensByDay: Record<string, number>;
}

/** The counter that, when fully left out for a day, also leaves out the tokens first checked that day. */
const TOKEN_KIND = 'tokenChecks';

export function applyExclusions(
  usage: UsageSummary,
  excluded: readonly Excluded[],
  kinds: readonly string[],
  fromDay: string,
): {
  since: string | null;
  counters: Record<string, number>;
  daily: UsageRow[];
  uniqueTokens: number;
  excluded: Excluded[];
} {
  const left = new Map<string, number>();
  for (const r of usage.rows) left.set(`${r.day} ${r.kind}`, r.n);
  const removed: Excluded[] = [];
  for (const e of excluded) {
    const key = `${e.day} ${e.kind}`;
    const have = left.get(key) ?? 0;
    const n = Math.min(have, e.n);
    if (n <= 0) continue;
    left.set(key, have - n);
    removed.push({ ...e, n });
  }
  const rows = usage.rows.map((r) => ({ ...r, n: left.get(`${r.day} ${r.kind}`) ?? 0 })).filter((r) => r.n > 0);
  const counters = Object.fromEntries(kinds.map((k) => [k, 0]));
  for (const r of rows) if (r.kind in counters) counters[r.kind]! += r.n;
  const tokenDayGone = (day: string) =>
    removed.some((e) => e.day === day && e.kind === TOKEN_KIND) && (left.get(`${day} ${TOKEN_KIND}`) ?? 0) === 0;
  let uniqueTokens = 0;
  for (const [day, n] of Object.entries(usage.tokensByDay)) if (!tokenDayGone(day)) uniqueTokens += n;
  return {
    since: rows.reduce<string | null>((min, r) => (min === null || r.day < min ? r.day : min), null),
    counters,
    daily: rows.filter((r) => r.day >= fromDay),
    uniqueTokens,
    excluded: removed,
  };
}
