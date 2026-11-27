// /v1/stats leaves out rows known not to be outside use (ADR 0036): subtraction without going below zero,
// tokens first checked on a fully left-out day, the day window, and the configured list against the
// readings taken on 23 and 26 Nov 2026 (every row was the project's own runs or a review session, so nothing is left).
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { applyExclusions, type Excluded, type UsageSummary } from '../src/stats/exclude.js';
import { UsageStore } from '../src/stats/usage.js';

const config = loadConfig();
const KINDS = [...new Set(Object.values(config.limits.stats.count))];

/** Raw usage behind GET /v1/stats, frozen: the rows read on 23 Nov 2026 plus the 16 token checks of 26 Nov
 *  (two review sessions opened /token/<a> on the live site without the internal header). */
const READING: UsageSummary = {
  rows: [
    { day: '2026-11-15', kind: 'previews', n: 10 },
    { day: '2026-11-15', kind: 'sdkDownloads', n: 2 },
    { day: '2026-11-16', kind: 'previews', n: 27 },
    { day: '2026-11-17', kind: 'previews', n: 27 },
    { day: '2026-11-17', kind: 'txLookups', n: 1 },
    { day: '2026-11-22', kind: 'approvalReads', n: 1 },
    { day: '2026-11-22', kind: 'previews', n: 1 },
    { day: '2026-11-22', kind: 'sdkDownloads', n: 1 },
    { day: '2026-11-22', kind: 'tokenChecks', n: 4 },
    { day: '2026-11-22', kind: 'txLookups', n: 1 },
    { day: '2026-11-26', kind: 'tokenChecks', n: 16 },
  ],
  tokensByDay: { '2026-11-22': 3, '2026-11-26': 2 },
};

const ex = (day: string, kind: string, n: number, reason: Excluded['reason'] = 'ownTests'): Excluded => ({ day, kind, n, reason });

describe('applyExclusions', () => {
  it('subtracts listed rows, never below zero, and reports only what it took out', () => {
    const usage: UsageSummary = { rows: [{ day: '2026-11-20', kind: 'previews', n: 5 }, { day: '2026-11-21', kind: 'previews', n: 2 }], tokensByDay: {} };
    const r = applyExclusions(usage, [ex('2026-11-20', 'previews', 9), ex('2026-11-21', 'previews', 1, 'review'), ex('2026-11-19', 'previews', 4)], ['previews', 'tokenChecks'], '2026-11-01');
    expect(r.counters).toEqual({ previews: 1, tokenChecks: 0 });
    expect(r.daily).toEqual([{ day: '2026-11-21', kind: 'previews', n: 1 }]);
    expect(r.since).toBe('2026-11-21');
    expect(r.excluded).toEqual([ex('2026-11-20', 'previews', 5), ex('2026-11-21', 'previews', 1, 'review')]);
    expect(Object.values(r.counters).every((n) => n >= 0)).toBe(true);
  });

  it('drops tokens first checked on a day whose token checks are all left out, and keeps them otherwise', () => {
    const usage: UsageSummary = { rows: [{ day: '2026-11-20', kind: 'tokenChecks', n: 3 }, { day: '2026-11-21', kind: 'tokenChecks', n: 3 }], tokensByDay: { '2026-11-20': 2, '2026-11-21': 2 } };
    const all = applyExclusions(usage, [ex('2026-11-20', 'tokenChecks', 3)], KINDS, '2026-11-01');
    expect(all.uniqueTokens).toBe(2);
    const part = applyExclusions(usage, [ex('2026-11-20', 'tokenChecks', 2)], KINDS, '2026-11-01');
    expect(part.uniqueTokens).toBe(4);
    expect(part.counters.tokenChecks).toBe(4);
  });

  it('counts totals over every day but lists only days inside the window', () => {
    const usage: UsageSummary = { rows: [{ day: '2026-10-01', kind: 'previews', n: 4 }, { day: '2026-11-21', kind: 'previews', n: 2 }], tokensByDay: {} };
    const r = applyExclusions(usage, [], KINDS, '2026-11-10');
    expect(r.counters.previews).toBe(6);
    expect(r.daily).toEqual([{ day: '2026-11-21', kind: 'previews', n: 2 }]);
    expect(r.since).toBe('2026-10-01');
  });

  it('leaves nothing of the 23 and 26 Nov readings with the configured list', () => {
    const r = applyExclusions(READING, config.limits.stats.excluded, KINDS, '2026-11-01');
    expect(Object.values(r.counters).every((n) => n === 0)).toBe(true);
    expect(r).toMatchObject({ since: null, daily: [], uniqueTokens: 0 });
    expect(r.excluded.reduce((s, e) => s + e.n, 0)).toBe(READING.rows.reduce((s, e) => s + e.n, 0));
  });

  it('shows outside use again when any one configured entry is removed', () => {
    const list = config.limits.stats.excluded;
    const covered = list.filter((e) => READING.rows.some((r) => r.day === e.day && r.kind === e.kind));
    expect(covered.length).toBe(READING.rows.length);
    for (const gone of covered) {
      const r = applyExclusions(READING, list.filter((e) => e !== gone), KINDS, '2026-11-01');
      expect(r.counters[gone.kind], `${gone.day} ${gone.kind}`).toBeGreaterThan(0);
    }
  });
});

describe('/v1/stats with left-out rows', () => {
  it('subtracts them from counters and days and lists them under excluded', async () => {
    let now = Date.parse('2026-11-20T10:00:00Z');
    const usage = new UsageStore(':memory:', () => now);
    for (let i = 0; i < 3; i++) usage.bump('previews');
    usage.bump('tokenChecks');
    usage.sawToken('0x00000000000000000000000000000000000000aa');
    now = Date.parse('2026-11-21T10:00:00Z');
    usage.bump('previews');
    const stats = { ...config.limits.stats, excluded: [ex('2026-11-20', 'previews', 3, 'review'), ex('2026-11-20', 'tokenChecks', 1, 'review')] };
    const cfg: Config = { ...config, limits: { ...config.limits, stats } };
    const app = buildApp({ config: cfg, usage, status: { status: { get: async () => ({}) as never }, usage, swaps: { read: async () => null }, now: () => now } });
    const body = (await app.inject({ url: '/v1/stats', remoteAddress: '8.8.8.8' })).json();
    expect(body.counters.previews).toBe(1);
    expect(body.counters.tokenChecks).toBe(0);
    expect(body.uniqueTokens).toBe(0);
    expect(body.since).toBe('2026-11-21');
    expect(body.daily).toEqual([{ day: '2026-11-21', kind: 'previews', n: 1 }]);
    expect(body.excluded).toEqual(stats.excluded);
  });
});
