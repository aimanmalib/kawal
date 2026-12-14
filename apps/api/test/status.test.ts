// /v1/status and /v1/stats offline: endpoint heights and latency with one endpoint down, the QIEDEX/oracle
// difference, the server-side cache; request counting that skips internal traffic and failures (K16); and
// GuardedSwap events counted with the project's own wallets apart.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, encodeEventTopics, encodeFunctionResult, pad } from 'viem';
import { buildApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { oracleAbi, v2RouterAbi } from '../src/engine/abi.js';
import { Chain } from '../src/engine/chain.js';
import { RpcError, type RpcCall } from '../src/engine/rpc.js';
import { counterFor } from '../src/stats/count.js';
import { SwapProgress } from '../src/stats/swap-progress.js';
import { SwapCounter } from '../src/stats/swaps.js';
import { UsageStore } from '../src/stats/usage.js';
import { StatusService } from '../src/status/status.js';
import { routerAbi } from '../src/swap/abi.js';

const config = loadConfig();
const NOW = 1_800_000_000;

function statusRpc(calls: string[]): RpcCall {
  const qieFeed = config.mainnet.oracle.feeds.QIE!.toLowerCase();
  return async (url, method, params) => {
    calls.push(`${new URL(url).host} ${method}`);
    if (url === config.mainnet.rpc[1]) throw new Error('down');
    if (method === 'eth_blockNumber') return '0x64';
    if (method === 'eth_simulateV1') throw new RpcError('eth_simulateV1: the method eth_simulateV1 does not exist/is not available', -32601);
    const call = params[0] as { to: string };
    if (call.to.toLowerCase() === config.mainnet.qiedex.router.toLowerCase()) {
      return encodeFunctionResult({ abi: v2RouterAbi, functionName: 'getAmountsOut', result: [10n ** 18n, 95_000n] });
    }
    const age = call.to.toLowerCase() === qieFeed ? 120 : 7200;
    return encodeFunctionResult({ abi: oracleAbi, functionName: 'latestRoundData', result: [1n, 10_000_000n, 0n, BigInt(NOW - age), 1n] });
  };
}

describe('StatusService', () => {
  it('reports each endpoint, feed ages and the QIEDEX/oracle difference, and caches one reading', async () => {
    const calls: string[] = [];
    let now = NOW * 1000;
    const s = new StatusService({ mainnet: config.mainnet, limits: config.limits, rpc: statusRpc(calls), now: () => now });
    const r = await s.get();
    expect(r.endpoints).toHaveLength(config.mainnet.rpc.length);
    expect(r.endpoints[0]).toMatchObject({ height: 100, latencyMs: 0 });
    expect(r.endpoints[1]).toMatchObject({ height: null, latencyMs: null });
    expect(r.endpoints.every((e) => !('url' in e))).toBe(true);
    expect(r.block).toBe(100);
    expect(r.feeds.find((f) => f.feed === 'QIE')?.ageSeconds).toBe(120);
    expect(r.qie).toEqual({ oracle: 0.1, dex: 0.095, diffBps: -500 });
    expect(r.gap).toEqual({
      method: 'eth_simulateV1',
      host: new URL(config.mainnet.rpc[0]!).host,
      available: false,
      code: -32601,
      message: 'the method eth_simulateV1 does not exist/is not available',
    });
    expect(r.limits).toEqual({ oracleMaxAgeSeconds: config.limits.watch.oracleMaxAgeSeconds, oracleDevBps: config.limits.watch.oracleDevBps, cacheSeconds: config.limits.status.cacheSeconds });
    const n = calls.length;
    await s.get();
    expect(calls.length).toBe(n);
    now += config.limits.status.cacheSeconds * 1000;
    await s.get();
    expect(calls.length).toBeGreaterThan(n);
  });

  it('answers with no block when every endpoint is down', async () => {
    const rpc: RpcCall = async () => {
      throw new Error('down');
    };
    const r = await new StatusService({ mainnet: config.mainnet, limits: config.limits, rpc, now: () => NOW * 1000 }).get();
    expect(r.block).toBeNull();
    expect(r.qie.diffBps).toBeNull();
    expect(r.feeds.every((f) => f.ageSeconds === null)).toBe(true);
    expect(r.gap).toBeNull();
  });

  it('reports the simulation call as available when it answers, and as unknown when it times out', async () => {
    const base = statusRpc([]);
    const answering: RpcCall = async (url, method, params, t) => (method === 'eth_simulateV1' ? [] : base(url, method, params, t));
    const ok = await new StatusService({ mainnet: config.mainnet, limits: config.limits, rpc: answering, now: () => NOW * 1000 }).get();
    expect(ok.gap).toMatchObject({ available: true, code: null, message: null });
    const silent: RpcCall = async (url, method, params, t) => {
      if (method === 'eth_simulateV1') throw new DOMException('timed out', 'TimeoutError');
      return base(url, method, params, t);
    };
    const none = await new StatusService({ mainnet: config.mainnet, limits: config.limits, rpc: silent, now: () => NOW * 1000 }).get();
    expect(none.gap).toBeNull();
  });
});

describe('counterFor', () => {
  it('matches route patterns exactly and prefixes ending in *', () => {
    const c = counterFor({ 'GET /v1/token/:address': 'tokenChecks', 'GET /sdk/*': 'sdkDownloads' });
    expect(c('GET', '/v1/token/:address', '/v1/token/0xabc')).toBe('tokenChecks');
    expect(c('POST', '/v1/token/:address', '/v1/token/0xabc')).toBeNull();
    expect(c('GET', '/*', '/sdk/kawal-sdk-0.1.0.tgz')).toBe('sdkDownloads');
    expect(c('GET', '/*', '/sdkx')).toBeNull();
  });
});

const ROUTER = '0x00000000000000000000000000000000000000c0';
const USER = '0x00000000000000000000000000000000000000d1';

function swapLog(user: string) {
  const topics = encodeEventTopics({ abi: routerAbi, eventName: 'GuardedSwap', args: { user: user as `0x${string}`, tokenIn: pad('0x01', { size: 20 }), tokenOut: pad('0x02', { size: 20 }) } });
  const data = encodeAbiParameters(
    [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint16' }, { type: 'uint16' }, { type: 'uint16' }, { type: 'uint16' }],
    [user as `0x${string}`, 1n, 1n, 0, 0, 0, 0],
  );
  return { topics, data };
}

describe('SwapCounter', () => {
  it('is null until the router is on mainnet', async () => {
    const before = { ...config.mainnet.kawal, router: null, routerBlock: null };
    const c = new SwapCounter(new Chain('x', async () => '0x1', 1000), before, 10);
    expect(await c.read()).toBeNull();
  });

  it('counts swaps and distinct wallets, project wallets apart, reading each block range once', async () => {
    const internal = config.mainnet.kawal.internalWallets[0]!;
    const ranges: string[] = [];
    let head = 25;
    const rpc: RpcCall = async (_u, method, params) => {
      if (method === 'eth_blockNumber') return '0x' + head.toString(16);
      const f = params[0] as { fromBlock: string; toBlock: string };
      ranges.push(`${Number(f.fromBlock)}-${Number(f.toBlock)}`);
      return Number(f.fromBlock) === 10 ? [swapLog(USER), swapLog(USER), swapLog(internal)] : [];
    };
    const kawal = { ...config.mainnet.kawal, router: ROUTER, routerBlock: 10 };
    const c = new SwapCounter(new Chain('x', rpc, 1000), kawal, 10);
    expect(await c.read()).toEqual({ swaps: 2, wallets: 1, internalSwaps: 1, toBlock: 25 });
    expect(ranges).toEqual(['10-19', '20-25']);
    head = 27;
    await c.read();
    expect(ranges.slice(2)).toEqual(['26-27']);
  });

  it('shares one scan between callers that arrive during it, so no block range is counted twice', async () => {
    const ranges: string[] = [];
    const rpc: RpcCall = async (_u, method, params) => {
      if (method === 'eth_blockNumber') return '0x19';
      const f = params[0] as { fromBlock: string; toBlock: string };
      ranges.push(`${Number(f.fromBlock)}-${Number(f.toBlock)}`);
      await new Promise((r) => setTimeout(r, 5));
      return Number(f.fromBlock) === 10 ? [swapLog(USER)] : [];
    };
    const kawal = { ...config.mainnet.kawal, router: ROUTER, routerBlock: 10 };
    const c = new SwapCounter(new Chain('x', rpc, 1000), kawal, 10);
    const [a, b] = await Promise.all([c.read(), c.read()]);
    expect(a).toEqual({ swaps: 1, wallets: 1, internalSwaps: 0, toBlock: 25 });
    expect(b).toEqual(a);
    expect(ranges).toEqual(['10-19', '20-25']);
  });
});

describe('SwapCounter progress on disk (decision 0079)', () => {
  const kawal = { ...config.mainnet.kawal, router: ROUTER, routerBlock: 10 };
  const OTHER = '0x' + 'cd'.repeat(20);
  const chainFor = (ranges: string[], head: () => number) =>
    new Chain(
      'x',
      async (_u, method, params) => {
        if (method === 'eth_blockNumber') return '0x' + head().toString(16);
        const f = params[0] as { fromBlock: string; toBlock: string };
        ranges.push(`${Number(f.fromBlock)}-${Number(f.toBlock)}`);
        const from = Number(f.fromBlock);
        return from === 10 ? [swapLog(USER), swapLog(kawal.internalWallets[0]!)] : from === 26 ? [swapLog(USER), swapLog(OTHER)] : [];
      },
      1000,
    );

  it('goes on after a restart from the last block read, with the same totals and distinct wallets', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kawal-swaps-'));
    try {
      const file = join(dir, 'swaps.sqlite');
      const first: string[] = [];
      let store = new SwapProgress(file);
      expect(await new SwapCounter(chainFor(first, () => 25), kawal, 10, store).read()).toEqual({ swaps: 1, wallets: 1, internalSwaps: 1, toBlock: 25 });
      store.close();
      store = new SwapProgress(file);
      const second: string[] = [];
      expect(await new SwapCounter(chainFor(second, () => 30), kawal, 10, store).read()).toEqual({ swaps: 3, wallets: 2, internalSwaps: 1, toBlock: 30 });
      expect(second).toEqual(['26-30']);
      store.close();
      const raw = readFileSync(file).toString('latin1').toLowerCase();
      for (const a of [USER, OTHER]) expect(raw).not.toContain(a.slice(2).toLowerCase());
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('starts over when the internal wallet list changes, so a wallet moved to it is not counted the old way', async () => {
    const store = new SwapProgress(':memory:');
    await new SwapCounter(chainFor([], () => 25), kawal, 10, store).read();
    const moved = { ...kawal, internalWallets: [...kawal.internalWallets, USER] };
    const ranges: string[] = [];
    expect(await new SwapCounter(chainFor(ranges, () => 25), moved, 10, store).read()).toEqual({ swaps: 0, wallets: 0, internalSwaps: 2, toBlock: 25 });
    expect(ranges).toEqual(['10-19', '20-25']);
    store.close();
  });
});

describe('/v1/stats and request counting', () => {
  const setup = () => {
    const cfg: Config = { ...config, limits: { ...config.limits, stats: { ...config.limits.stats, count: { 'GET /v1/i18n/:locale': 'i18nReads' } } } };
    const usage = new UsageStore(':memory:', () => NOW * 1000);
    const status = { status: { get: async () => ({}) as never }, usage, swaps: { read: async () => null } };
    return { app: buildApp({ config: cfg, usage, status }), usage };
  };

  it('counts public answers only: not internal addresses, the internal header or failures', async () => {
    const { app } = setup();
    await app.inject({ url: '/v1/i18n/en', remoteAddress: '8.8.8.8' });
    await app.inject({ url: '/v1/i18n/ms', remoteAddress: '8.8.4.4' });
    await app.inject({ url: '/v1/i18n/en', remoteAddress: '127.0.0.1' });
    await app.inject({ url: '/v1/i18n/en', remoteAddress: '172.18.0.5' });
    await app.inject({ url: '/v1/i18n/en', remoteAddress: '8.8.8.8', headers: { [config.limits.stats.internalHeader]: '1' } });
    await app.inject({ url: '/v1/i18n/xx', remoteAddress: '8.8.8.8' }); // 404
    const res = await app.inject({ url: '/v1/stats', remoteAddress: '8.8.8.8' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.counters).toEqual({ i18nReads: 2 });
    expect(body.since).toBe(new Date(NOW * 1000).toISOString().slice(0, 10));
    expect(body.daily).toEqual([{ day: body.since, kind: 'i18nReads', n: 2 }]);
    expect(body.swaps).toEqual({ deployed: false });
    expect(body.excludes.internalWallets).toEqual(config.mainnet.kawal.internalWallets);
  });

  it('does not count a preview asked for one of the project\'s own wallets (the /judge example, the demo quote)', async () => {
    const cfg: Config = { ...config, limits: { ...config.limits, stats: { ...config.limits.stats, count: { 'POST /v1/i18n/:locale': 'previews' } } } };
    const usage = new UsageStore(':memory:', () => NOW * 1000);
    const status = { status: { get: async () => ({}) as never }, usage, swaps: { read: async () => null } };
    const app = buildApp({ config: cfg, usage, status });
    app.post('/v1/i18n/:locale', async () => ({ ok: true }));
    const own = config.mainnet.kawal.internalWallets[0]!;
    await app.inject({ method: 'POST', url: '/v1/i18n/en', remoteAddress: '8.8.8.8', payload: { from: own.toUpperCase().replace('0X', '0x') } });
    await app.inject({ method: 'POST', url: '/v1/i18n/en', remoteAddress: '8.8.8.8', payload: { from: '0x00000000000000000000000000000000000c0ffe' } });
    expect((await app.inject({ url: '/v1/stats', remoteAddress: '8.8.8.8' })).json().counters).toEqual({ previews: 1 });
  });

  it('answers /v1/status with 503 when the reading fails', async () => {
    const usage = new UsageStore(':memory:');
    const app = buildApp({ config, usage, status: { status: { get: async () => Promise.reject(new Error('x')) }, usage, swaps: { read: async () => null } } });
    const res = await app.inject({ url: '/v1/status?lang=ms' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'status_unavailable', message: (config.i18n.ms!.errors as Record<string, string>).statusUnavailable });
  });
});
