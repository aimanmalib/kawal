// The token board kept between requests and restarts: a stable token list, the last report of every token
// however old, and the scheduled sweep with its retry. Board reads replay test/fixtures/token-live.json;
// the fork runs are replaced by a pool that answers a fixed report, so every board token can be "checked".
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { PoolLike } from '../src/engine/service.js';
import { BoardStore } from '../src/token/board-store.js';
import { config, replayTokenService, type Override } from './token-replay.js';

const tc = config.limits.tokenCheck;
const PAIRS_LENGTH = '"data":"0x574f2ba3"';

function fakePool(o: { fail?: () => boolean; block?: () => number } = {}) {
  const runs: number[] = [];
  const pool: PoolLike = {
    run: async <T,>() => {
      runs.push(runs.length);
      if (o.fail?.()) throw new Error('eth_call: HTTP 429');
      const report = {
        token: '0x0000000000000000000000000000000000000000',
        chainId: 1990,
        block: o.block?.() ?? 100,
        route: null,
        trip: null,
        facts: { name: 'Sample Token', symbol: 'SMPL' },
        maxTaxBps: null,
        verdict: 1,
        reasons: [],
      };
      return report as unknown as T;
    },
  };
  return { pool, runs };
}

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('token board kept between requests', () => {
  it('reads the pools once and answers ten requests with the same list', async () => {
    let reads = 0;
    const count: Override = (key) => {
      if (key.includes(PAIRS_LENGTH)) reads++;
      return undefined;
    };
    const { service } = replayTokenService('board', { override: count, pool: fakePool().pool });
    const app = buildApp({ config, tokens: service });
    const sizes: number[] = [];
    for (let i = 0; i < 10; i++) sizes.push((await app.inject({ method: 'GET', url: '/v1/tokens' })).json().tokens.length);
    expect(new Set(sizes).size).toBe(1);
    expect(sizes[0]).toBeGreaterThan(0);
    expect(reads).toBe(1);
  });

  it('shows the last report with its name, symbol and time after the preview cache has expired', async () => {
    let now = 5_000_000;
    const { service } = replayTokenService('board', { now: () => now, pool: fakePool().pool });
    const first = (await service.list()).tokens[0]!;
    await service.check(first.token);
    now += tc.cacheMinutes * 60_000 * 4;
    expect(service.cached(first.token)).toBeNull();
    const row = (await service.list()).tokens.find((t) => t.token === first.token)!;
    expect(row.report).toMatchObject({ verdict: 1, name: 'Sample Token', symbol: 'SMPL', checkedAt: 5_000_000, block: 100 });
  });

  it('keeps the list and reports in the data file across a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kawal-board-'));
    dirs.push(dir);
    const file = join(dir, 'board.sqlite');
    const a = new BoardStore(file);
    const one = replayTokenService('board', { store: a, pool: fakePool().pool });
    const before = await one.service.list();
    await one.service.check(before.tokens[0]!.token);
    a.close();

    const b = new BoardStore(file);
    const fresh = fakePool();
    let reads = 0;
    const two = replayTokenService('board', { store: b, pool: fresh.pool, override: (k) => (k.includes(PAIRS_LENGTH) ? (reads++, undefined) : undefined) });
    const after = await two.service.list();
    b.close();
    expect(after.tokens.map((t) => t.token)).toEqual(before.tokens.map((t) => t.token));
    expect(after.tokens.find((t) => t.token === before.tokens[0]!.token)!.report?.symbol).toBe('SMPL');
    expect(reads).toBe(0);
    expect(fresh.runs).toHaveLength(0);
  });

  it('never replaces a report with one from an earlier block', () => {
    const store = new BoardStore(':memory:');
    const base = { token: '0xabc', checkedAt: 1, block: 20, verdict: 2 } as never;
    store.saveReport(base);
    store.saveReport({ ...(base as object), block: 19, verdict: 1 } as never);
    expect(store.report('0xABC')).toMatchObject({ block: 20, verdict: 2 });
    store.close();
  });
});

describe('board sweep', () => {
  it('checks every token once, skips fresh reports, and checks again after boardRefreshHours', async () => {
    let now = 1_000_000;
    const fake = fakePool();
    const { service } = replayTokenService('board', { now: () => now, pool: fake.pool });
    const first = await service.sweep();
    const size = (await service.list()).tokens.length;
    expect(first).toEqual({ checked: size, failed: 0, pending: false });
    expect((await service.list()).tokens.every((t) => t.report !== null)).toBe(true);
    expect(await service.sweep()).toEqual({ checked: 0, failed: 0, pending: false });
    now += tc.boardRefreshHours * 3_600_000;
    expect((await service.sweep()).checked).toBe(size);
    expect(fake.runs).toHaveLength(size * 2);
    expect(service.nextSweepMs(false)).toBe(tc.boardRefreshHours * 3_600_000);
  });

  it('backs off after a failed check, keeps going, and asks for an early retry', async () => {
    let failures = 2;
    const fake = fakePool({ fail: () => failures-- > 0 });
    const { service } = replayTokenService('board', { pool: fake.pool });
    const r = await service.sweep();
    const size = (await service.list()).tokens.length;
    expect(r).toEqual({ checked: size - 2, failed: 2, pending: true });
    expect(service.nextSweepMs(true)).toBe(tc.boardRetryMinutes * 60_000);
    const again = await service.sweep();
    expect(again).toEqual({ checked: 2, failed: 0, pending: false });
  });

  it('retries a pool read that failed before calling the read partial', async () => {
    let failures = 2;
    const flaky: Override = (key) => (key.includes('"data":"0x0dfe1681"') && failures-- > 0 ? { error: { message: 'eth_call: HTTP 429' } } : undefined);
    const { service } = replayTokenService('board', { override: flaky, pool: fakePool().pool });
    expect((await service.refreshBoard()).complete).toBe(true);
  });

  it('lists Kawal test tokens after every other token, tagged as fixtures', async () => {
    const store = new BoardStore(':memory:');
    const trap = config.mainnet.kawal.fixtures.trap!.toLowerCase();
    const other = '0xffffffffffffffffffffffffffffffffffffffff';
    store.saveBoard({ at: Date.now(), complete: true, tokens: [{ token: trap, pairs: ['0x01'] }, { token: other, pairs: ['0x02'] }] });
    const { service } = replayTokenService('board', { store, pool: fakePool().pool });
    const tokens = (await service.list()).tokens;
    expect(tokens.map((t) => [t.token, t.fixture])).toEqual([
      [other, false],
      [trap, true],
    ]);
    store.close();
  });
});
