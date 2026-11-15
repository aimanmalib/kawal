// QIELend (PRD 4.9) offline: a real borrower's reads replayed from a pinned block, the health / liquidation
// maths on hand-built positions, the GET /v1/lend route, and A3 edges in the watcher (PRD 4.8).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Chain } from '../src/engine/chain.js';
import type { RpcCall } from '../src/engine/rpc.js';
import { lendReport, liquidationPrice, type LendReport } from '../src/lend/health.js';
import { readLend, type LendRaw } from '../src/lend/reader.js';
import { LendService } from '../src/lend/service.js';
import { lendAlerts } from '../src/watch/market.js';
import { WatchStore } from '../src/watch/store.js';
import { Watcher } from '../src/watch/watcher.js';

const config = loadConfig();
const fixture = JSON.parse(readFileSync(new URL('./fixtures/lend-live.json', import.meta.url), 'utf8')) as {
  account: string;
  block: number;
  calls: Record<string, string>;
};
const hexBlock = '0x' + fixture.block.toString(16);

/** Replays recorded eth_call answers; unknown calls revert. */
const replay =
  (seen: string[] = []): RpcCall =>
  async (_u, method, params) => {
    if (method === 'eth_blockNumber') return hexBlock;
    if (method !== 'eth_call') throw new Error(`unexpected ${method}`);
    const c = params[0] as { to: string; data: string };
    seen.push(c.data.slice(0, 10));
    const out = fixture.calls[`${c.to.toLowerCase()}:${c.data}`];
    if (out === undefined) throw new Error('execution reverted');
    return out;
  };

const E18 = 10n ** 18n;
const market = (over: Partial<LendRaw['markets'][number]>): LendRaw['markets'][number] => ({
  id: 'qusdc', market: '0x' + '1'.repeat(40), underlying: 'qusdc', symbol: 'QUSDC', decimals: 6, entered: true,
  supplied: 0n, borrowed: 0n, collateralFactor: (E18 * 8n) / 10n, price: 10n ** 30n, ...over,
});
const wqie = (over: Partial<LendRaw['markets'][number]>) =>
  market({ id: 'wqie', underlying: 'wqie', symbol: 'WQIE', decimals: 18, collateralFactor: E18 / 2n, price: E18 / 5n, ...over });
const raw = (markets: LendRaw['markets'], shortfall = 0n): LendRaw => ({ account: '0x' + 'a'.repeat(40), block: 7, markets, liquidity: 0n, shortfall });

describe('readLend + lendReport (recorded borrower)', () => {
  it('matches the comptroller: collateral − borrowed = its liquidity, and health = collateral ÷ borrowed', async () => {
    const r = lendReport(await readLend(new Chain('x', replay(), 1000), config.mainnet, fixture.account, fixture.block, 2), 'wqie');
    expect(r.active).toBe(true);
    expect(r.partial).toBe(false);
    expect(r.markets.map((m) => m.id).sort()).toEqual(Object.keys(config.mainnet.lend.markets).sort());
    expect(r.borrowedUsd).toBeGreaterThan(0);
    expect(r.collateralUsd - r.borrowedUsd).toBeCloseTo(r.liquidityUsd!, 2);
    expect(r.health).toBeCloseTo(r.collateralUsd / r.borrowedUsd, 9);
    expect(r.shortfallUsd).toBe(0);
    const q = r.markets.find((m) => m.movesWithQie)!;
    expect(q.priceUsd).toBe(r.qiePriceUsd);
    expect(BigInt(q.supplied)).toBeGreaterThan(0n);
  });

  it('skipIdle reads one call for an address in no market', async () => {
    const seen: string[] = [];
    const rpc: RpcCall = async (_u, _m, params) => {
      seen.push((params[0] as { data: string }).data.slice(0, 10));
      return '0x' + '20'.padStart(64, '0') + '0'.repeat(64); // empty address[]
    };
    const out = await readLend(new Chain('x', rpc, 1000), config.mainnet, '0x' + 'b'.repeat(40), 1, 2, true);
    expect(out.markets).toEqual([]);
    expect(seen).toHaveLength(1);
  });

  it('throws when a market answers a Compound error code instead of a snapshot', async () => {
    const bad: RpcCall = async (u, m, p) => {
      const out = (await replay()(u, m, p, 0)) as string;
      return (p[0] as { data: string }).data.startsWith('0xc37f68e2') ? '0x' + '1'.padStart(64, '0') + out.slice(66) : out;
    };
    await expect(readLend(new Chain('x', bad, 1000), config.mainnet, fixture.account, fixture.block, 1)).rejects.toThrow(/unreadable/);
  });
});

describe('lendReport maths', () => {
  it('values markets with the lending oracle and counts collateral only where entered', () => {
    // 1000 WQIE at 0.20 USD, CF 50% → 100 USD collateral; 500 QUSDC supplied but not entered; 50 QUSDC borrowed.
    const r = lendReport(raw([wqie({ supplied: 1000n * E18 }), market({ supplied: 500_000_000n, borrowed: 50_000_000n, entered: false })]), 'wqie');
    expect(r.suppliedUsd).toBeCloseTo(700, 9);
    expect(r.collateralUsd).toBeCloseTo(100, 9);
    expect(r.health).toBeCloseTo(2, 9);
    expect(r.markets[0]).toMatchObject({ collateralFactorBps: 5000, priceUsd: 0.2, movesWithQie: true });
    // QIE must fall to half for health 1.
    expect(r.liquidationQiePrice).toBeCloseTo(0.1, 9);
    expect(r.scenario).toEqual({ collateralQie: 100, collateralOther: 0, borrowQie: 0, borrowOther: 50 });
  });

  it('has no health without a borrow, and no liquidation price when QIE moves cannot cause one', () => {
    expect(lendReport(raw([wqie({ supplied: E18 })]), 'wqie').health).toBeNull();
    // Stable collateral, stable borrow: QIE price does not matter.
    expect(lendReport(raw([market({ supplied: 100_000_000n, borrowed: 10_000_000n })]), 'wqie').liquidationQiePrice).toBeNull();
  });

  it('finds the rising price when the account borrows WQIE against stable collateral', () => {
    // 100 USD stable × 80% = 80 collateral; borrows 200 WQIE = 40 USD → health 2 → liquidated when QIE doubles.
    const r = lendReport(raw([market({ supplied: 100_000_000n }), wqie({ borrowed: 200n * E18, entered: false })]), 'wqie');
    expect(r.health).toBeCloseTo(2, 9);
    expect(r.liquidationQiePrice).toBeCloseTo(0.4, 9);
  });

  it('marks a position without a price as partial and gives no health', () => {
    const r = lendReport(raw([market({ supplied: 1n, borrowed: 1n, price: null })]), 'wqie');
    expect(r).toMatchObject({ partial: true, health: null, liquidationQiePrice: null });
  });

  it('liquidationPrice handles zero and negative multipliers', () => {
    expect(liquidationPrice({ collateralQie: 1, collateralOther: 0, borrowQie: 1, borrowOther: 0 }, 1)).toBeNull();
    expect(liquidationPrice({ collateralQie: 10, collateralOther: 10, borrowQie: 0, borrowOther: 5 }, 1)).toBeNull();
    expect(liquidationPrice({ collateralQie: 1, collateralOther: 0, borrowQie: 0, borrowOther: 1 }, null)).toBeNull();
  });
});

describe('GET /v1/lend/:owner', () => {
  const setup = (fail = false) => {
    const service = new LendService({ chain: new Chain('x', fail ? async () => { throw new Error('down'); } : replay(), 1000), mainnet: config.mainnet, limits: config.limits.lend });
    return buildApp({ config, lend: { service, resolve: async (l) => (l === 'alice' ? fixture.account : null) } });
  };

  it('answers by address or name with the report, CORS open', async () => {
    const app = setup();
    const res = await app.inject({ url: `/v1/lend/alice.${config.mainnet.names.tld}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(res.json()).toMatchObject({ account: fixture.account, block: fixture.block, name: `alice.${config.mainnet.names.tld}`, healthAlertBelow: config.limits.watch.lendHealthMin });
    expect((await app.inject({ url: `/v1/lend/${fixture.account.toUpperCase().replace('0X', '0x')}` })).json().account).toBe(fixture.account);
  });

  it('rejects bad input, unknown names and an unreadable market', async () => {
    const app = setup();
    expect((await app.inject({ url: '/v1/lend/nope' })).statusCode).toBe(400);
    expect((await app.inject({ url: `/v1/lend/bob.${config.mainnet.names.tld}` })).statusCode).toBe(404);
    const down = await setup(true).inject({ url: `/v1/lend/${fixture.account}?lang=ms` });
    expect(down.statusCode).toBe(503);
    expect(down.json()).toEqual({ error: 'lend_unavailable', message: (config.i18n.ms!.errors as Record<string, string>).lendUnavailable });
  });

  it('limits lookups per IP', async () => {
    const app = setup();
    const codes = [];
    for (let i = 0; i <= config.limits.lend.perMinutePerIp; i++) codes.push((await app.inject({ url: `/v1/lend/${fixture.account}` })).statusCode);
    expect(codes.at(-1)).toBe(429);
    expect(codes.slice(0, -1).every((c) => c === 200)).toBe(true);
  });
});

describe('A3', () => {
  const lim = config.limits.watch;
  const report = (account: string, health: number | null, shortfall = 0): LendReport =>
    ({ ...lendReport(raw([]), 'wqie'), account, health, shortfallUsd: shortfall });
  const memory = () => {
    const m = new Map<string, string>();
    return { get: (n: string) => m.get(n) ?? null, set: (n: string, v: string) => void m.set(n, v) };
  };

  it('fires once per subscription when health drops under the limit, and again only after it clears', () => {
    const a = '0x' + 'c'.repeat(40);
    const watched = new Map([[a, ['s1', 's2']]]);
    const st = memory();
    const low = lendAlerts([report(a, lim.lendHealthMin - 0.01)], watched, lim, st);
    expect(low.map((x) => [x.subId, x.code, x.params.level])).toEqual([['s1', 'A3', 'caution'], ['s2', 'A3', 'caution']]);
    expect(lendAlerts([report(a, lim.lendHealthMin - 0.2)], watched, lim, st)).toEqual([]);
    expect(lendAlerts([report(a, lim.lendHealthMin + 1)], watched, lim, st)).toEqual([]);
    const short = lendAlerts([report(a, 0.9, 12.5)], watched, lim, st);
    expect(short[0]!.params).toMatchObject({ level: 'danger', shortfallUsd: '12.50', health: '0.90' });
  });

  it('ignores healthy and borrow-free accounts', () => {
    const a = '0x' + 'd'.repeat(40);
    expect(lendAlerts([report(a, null), report(a, lim.lendHealthMin)], new Map([[a, ['s']]]), lim, memory())).toEqual([]);
  });

  it('the watcher reads watched addresses on the market check and stores A3', async () => {
    const store = new WatchStore(':memory:');
    const sub = store.create({ address: fixture.account, webhook: null, locale: 'en', ip: '1.1.1.1' });
    // The recorded borrower is healthy; a limit above its health makes it fire.
    const r = lendReport(await readLend(new Chain('x', replay(), 1000), config.mainnet, fixture.account, fixture.block, 1), 'wqie');
    const limits = { ...lim, lendHealthMin: r.health! + 1 };
    const w = new Watcher({ chain: new Chain('x', replay(), 1000), store, mainnet: config.mainnet, rules: config.rules, limits, lend: config.limits.lend, contracts: { get: async () => null }, post: async () => 200 });
    await w.market();
    const a3 = store.feed(sub.id, 10).filter((x) => x.code === 'A3');
    expect(a3).toHaveLength(1);
    expect(a3[0]!.params).toMatchObject({ account: fixture.account, health: r.health!.toFixed(2) });
    await w.market();
    expect(store.feed(sub.id, 10).filter((x) => x.code === 'A3')).toHaveLength(1);
  });
});
