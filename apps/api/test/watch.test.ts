// Watch (PRD 4.8) offline: A1/A2 detection from RPC-shaped logs and blocks, the watcher tick against a
// scripted RPC (cursor, R01–R04 flags), A5/A6 edges, signed webhook delivery with retries, feeds and routes.
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { encodeFunctionResult } from 'viem';
import { buildApp } from '../src/app.js';
import { APPROVAL, APPROVAL_FOR_ALL } from '../src/approvals/logs.js';
import { loadConfig } from '../src/config.js';
import { oracleAbi, v2RouterAbi } from '../src/engine/abi.js';
import { Chain } from '../src/engine/chain.js';
import type { RpcCall } from '../src/engine/rpc.js';
import { detect, TRANSFER, type RpcLog } from '../src/watch/detect.js';
import { marketAlerts, type MarketReading } from '../src/watch/market.js';
import { WatchStore } from '../src/watch/store.js';
import { Watcher } from '../src/watch/watcher.js';
import type { Poster } from '../src/watch/webhook.js';

const config = loadConfig();
const lim = config.limits.watch;
const OWNER = '0x2d0aecc715e105bc223110387f73c35b04d3d2e6';
const OTHER = '0x00000000000000000000000000000000000000e1';
const TOKEN = '0x00000000000000000000000000000000000000a0';
const SHADY = '0x00000000000000000000000000000000000000f1'; // unverified contract
const pad = (a: string) => '0x' + a.slice(2).padStart(64, '0');
const word = (n: bigint) => '0x' + n.toString(16).padStart(64, '0');
const MAX = 2n ** 256n - 1n;

function log(topics: string[], data: string, block: number, index: number, address = TOKEN): RpcLog {
  return { address, topics, data, blockNumber: '0x' + block.toString(16), transactionHash: '0x' + String(block).padStart(64, '0'), logIndex: '0x' + index.toString(16) };
}

const LOGS = [
  log([APPROVAL, pad(OWNER), pad(SHADY)], word(MAX), 101, 0),
  log([APPROVAL, pad(OWNER), pad(OTHER)], word(0n), 101, 1), // revoke: not an alert
  log([APPROVAL_FOR_ALL, pad(OWNER), pad(OTHER)], word(1n), 101, 2),
  log([TRANSFER, pad(OWNER), pad(OTHER)], word(5n), 102, 0),
  log([TRANSFER, pad(OTHER), pad(OWNER)], word(5n), 102, 1), // incoming: not an alert
  log([TRANSFER, pad(OWNER), pad(OTHER), word(7n)], '0x', 102, 2), // ERC-721
];
const TXS = [
  { hash: '0x' + 'aa'.repeat(32), from: OWNER.toUpperCase().replace('0X', '0x'), to: OTHER, value: '0x10', blockNumber: '0x66' },
  { hash: '0x' + 'bb'.repeat(32), from: OWNER, to: OTHER, value: '0x0', blockNumber: '0x66' },
];

describe('detect', () => {
  it('finds new approvals and outgoing transfers of watched addresses only', () => {
    const { approvals, transfers } = detect(LOGS, TXS, new Map([[OWNER, ['s1']]]));
    expect(approvals.map((a) => [a.kind, a.spender, a.amount])).toEqual([
      ['erc20', SHADY, MAX],
      ['operator', OTHER, null],
    ]);
    expect(transfers.map((t) => [t.params.token, t.params.amount, t.params.tokenId])).toEqual([
      [TOKEN, '5', null],
      [TOKEN, null, '7'],
      [null, '16', null],
    ]);
    expect(detect(LOGS, TXS, new Map()).transfers).toEqual([]);
  });
});

function scriptedRpc(latest: number, calls: string[]): RpcCall {
  return async (_url, method, params) => {
    calls.push(method);
    if (method === 'eth_blockNumber') return '0x' + latest.toString(16);
    if (method === 'eth_getLogs') {
      const f = params[0] as { fromBlock: string; toBlock: string };
      return LOGS.filter((l) => Number(l.blockNumber) >= Number(f.fromBlock) && Number(l.blockNumber) <= Number(f.toBlock));
    }
    if (method === 'eth_getBlockByNumber') return { transactions: TXS.filter((t) => t.blockNumber === params[0]) };
    if (method === 'eth_getCode') return params[0] === SHADY ? '0x6001' : '0x';
    throw new Error(`unexpected ${method}`);
  };
}

function watcher(store: WatchStore, latest: number, post: Poster = async () => 200, now = () => 1_800_000_000_000) {
  const calls: string[] = [];
  const w = new Watcher({
    chain: new Chain('http://rpc', scriptedRpc(latest, calls), 1000),
    store, mainnet: config.mainnet, rules: config.rules, limits: lim, lend: config.limits.lend,
    contracts: { get: async () => ({ verified: false, name: null, abi: null }) },
    post, now,
  });
  return { w, calls };
}

describe('Watcher.tick', () => {
  it('starts at the current block, then raises A1 with flags and A2 once per subscription', async () => {
    const store = new WatchStore(':memory:');
    const sub = store.create({ address: OWNER, webhook: null, locale: 'en', ip: '1.1.1.1' });
    expect(await watcher(store, 100).w.tick()).toBeNull();
    expect(store.getState('cursor')).toBe('100');

    const { w } = watcher(store, 105);
    expect(await w.tick()).toBe(105);
    const feed = store.feed(sub.id, 50);
    const a1 = feed.filter((a) => a.code === 'A1');
    expect(a1.map((a) => [a.params.spender, a.params.flags, a.params.level])).toEqual([
      [OTHER, 'R02,R03', config.rules.R02.level], // OTHER has no code
      [SHADY, 'R01,R04', config.rules.R01.escalatedLevel],
    ]);
    expect(feed.filter((a) => a.code === 'A2')).toHaveLength(3);

    // The same range read again (cursor reset) stores nothing twice.
    store.setState('cursor', '100');
    await w.tick();
    expect(store.feed(sub.id, 50)).toHaveLength(feed.length);
  });

  it('moves the cursor without reading logs when nobody is subscribed, and reads at most maxBlocksPerTick', async () => {
    const store = new WatchStore(':memory:');
    store.setState('cursor', '0');
    const { w, calls } = watcher(store, 10_000);
    expect(await w.tick()).toBe(lim.maxBlocksPerTick);
    expect(calls).toEqual(['eth_blockNumber']);
  });
});

describe('webhook delivery', () => {
  it('signs the body with the subscription secret and stops after a 2xx', async () => {
    const store = new WatchStore(':memory:');
    const sub = store.create({ address: OWNER, webhook: 'https://hooks.example.com/k', locale: 'en', ip: '1.1.1.1' });
    store.setState('cursor', '100');
    const sent: { body: string; sig: string }[] = [];
    const { w } = watcher(store, 101, async (_url, body, headers) => {
      sent.push({ body, sig: headers['x-kawal-signature']! });
      return 204;
    });
    await w.tick();
    expect(await w.deliverDue()).toBe(2);
    expect(await w.deliverDue()).toBe(0);
    const { body, sig } = sent[0]!;
    const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(sig)!;
    expect(v1).toBe(createHmac('sha256', sub.webhookSecret!).update(`${t}.${body}`).digest('hex'));
    expect(JSON.parse(body)).toMatchObject({ subscription: sub.id, code: 'A1', block: 101 });
  });

  it('retries on the configured schedule and gives up after the last attempt', async () => {
    let clock = 1_800_000_000_000;
    const store = new WatchStore(':memory:', () => clock);
    store.create({ address: OWNER, webhook: 'https://hooks.example.com/k', locale: 'en', ip: '1.1.1.1' });
    store.setState('cursor', '101');
    let tries = 0;
    const { w } = watcher(store, 102, async () => (tries++, 500), () => clock);
    await w.tick(); // block 102: three A2 alerts
    for (let attempt = 0; attempt < lim.webhook.attempts; attempt++) {
      expect(await w.deliverDue()).toBe(0);
      clock += Math.max(...lim.webhook.retryAfterMs);
    }
    expect(tries).toBe(3 * lim.webhook.attempts);
    await w.deliverDue();
    expect(tries).toBe(3 * lim.webhook.attempts);
  });
});

describe('market alerts', () => {
  const reading = (dex: number, ageQie: number): MarketReading => ({ block: 1, oracle: 1, dex, feeds: { QIE: ageQie, ETH: 60 } });
  it('fires A5 and A6 once when the condition starts and again only after it clears', () => {
    const state = new Map<string, string>();
    const s = { get: (n: string) => state.get(n) ?? null, set: (n: string, v: string) => void state.set(n, v) };
    const over = 1 + (lim.oracleDevBps + 50) / 10_000;
    expect(marketAlerts(reading(over, lim.oracleMaxAgeSeconds + 1), lim, s).map((a) => [a.code, a.key])).toEqual([
      ['A5', 'QIE'],
      ['A6', 'QIE'],
    ]);
    expect(marketAlerts(reading(over, lim.oracleMaxAgeSeconds + 1), lim, s)).toEqual([]);
    expect(marketAlerts(reading(1, 0), lim, s)).toEqual([]);
    expect(marketAlerts(reading(over, 0), lim, s).map((a) => a.code)).toEqual(['A5']);
  });

  it('reads the QIE oracle and the QIEDEX quote at one block', async () => {
    const store = new WatchStore(':memory:');
    const qie = config.mainnet.oracle.feeds.QIE!.toLowerCase();
    const now = 1_800_000_000;
    const rpc: RpcCall = async (_u, method, params) => {
      if (method === 'eth_blockNumber') return '0x10';
      const call = params[0] as { to: string };
      if (call.to.toLowerCase() === config.mainnet.qiedex.router.toLowerCase()) {
        return encodeFunctionResult({ abi: v2RouterAbi, functionName: 'getAmountsOut', result: [10n ** 18n, 900_000n] });
      }
      const fresh = call.to.toLowerCase() === qie ? now - 60 : now - lim.oracleMaxAgeSeconds - 3600;
      return encodeFunctionResult({ abi: oracleAbi, functionName: 'latestRoundData', result: [1n, 100_000_000n, 0n, BigInt(fresh), 1n] });
    };
    const w = new Watcher({ chain: new Chain('x', rpc, 1000), store, mainnet: config.mainnet, rules: config.rules, limits: lim, lend: config.limits.lend, contracts: { get: async () => null }, post: async () => 200, now: () => now * 1000 });
    const added = await w.market();
    const codes = store.feed(null, 50).map((a) => a.code);
    expect(codes.filter((c) => c === 'A5')).toHaveLength(1); // 0.90 vs 1.00 = 1000 bps
    expect(codes.filter((c) => c === 'A6')).toHaveLength(Object.keys(config.mainnet.oracle.feeds).length - 1);
    expect(added).toBe(codes.length);
  });
});

describe('watch routes', () => {
  const setup = () => {
    const store = new WatchStore(':memory:');
    const app = buildApp({ config, watch: { store, resolve: async (label) => (label === 'alice' ? OWNER : null) } });
    return { store, app };
  };

  it('creates by address or name, serves JSON and Atom feeds, and deletes only with the token', async () => {
    const { store, app } = setup();
    const res = await app.inject({ method: 'POST', url: '/v1/watch', payload: { address: `alice.${config.mainnet.names.tld}` } });
    expect(res.statusCode).toBe(201);
    const sub = res.json();
    expect(sub).toMatchObject({ address: OWNER, webhook: null, feeds: { json: `/v1/watch/${sub.id}/feed` } });
    store.addAlerts([{ subId: sub.id, code: 'A2', block: 9, tx: '0x' + '1'.repeat(64), key: '0', params: { from: OWNER, to: '<b>&"', token: TOKEN, amount: '1', tokenId: null } }]);

    const json = await app.inject({ url: `${sub.feeds.json}?lang=ms` });
    expect(json.json().items[0]).toMatchObject({ code: 'A2', block: 9, link: `${config.mainnet.explorer.url}/tx/0x${'1'.repeat(64)}` });
    expect(json.json().items[0].title).toContain('Pindahan token keluar');

    const atom = await app.inject({ url: sub.feeds.atom });
    expect(atom.headers['content-type']).toContain('application/atom+xml');
    expect(atom.body).toContain('&#60;b&#62;&#38;&#34;');
    expect(atom.body).not.toContain('<b>');

    expect((await app.inject({ method: 'DELETE', url: `/v1/watch/${sub.id}`, headers: { authorization: 'Bearer wrong-token-value' } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/v1/watch/${sub.id}`, headers: { authorization: `Bearer ${sub.token}` } })).statusCode).toBe(204);
    expect((await app.inject({ url: sub.feeds.json })).statusCode).toBe(404);
    await app.close();
  });

  it('refuses bad addresses, unknown names and more than the daily number per IP', async () => {
    const { app } = setup();
    expect((await app.inject({ method: 'POST', url: '/v1/watch', payload: { address: '0x123' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/v1/watch', payload: { address: `bob.${config.mainnet.names.tld}` } })).statusCode).toBe(400);
    for (let i = 0; i < lim.subscriptionsPerIpPerDay; i++) {
      expect((await app.inject({ method: 'POST', url: '/v1/watch', payload: { address: OWNER } })).statusCode).toBe(201);
    }
    const over = await app.inject({ method: 'POST', url: '/v1/watch', payload: { address: OWNER } });
    expect(over.statusCode).toBe(429);
    expect(over.headers['retry-after']).toBe('86400');
    await app.close();
  });

  it('serves the global feed', async () => {
    const { store, app } = setup();
    store.addAlerts([{ subId: null, code: 'A6', block: 5, tx: null, key: 'QIE', params: { feed: 'QIE', ageHours: 13, limitHours: 12 } }]);
    const res = await app.inject({ url: '/v1/watch/global/feed' });
    expect(res.json().items[0]).toMatchObject({ code: 'A6', level: 'caution', link: `${config.mainnet.explorer.url}/block/5` });
    expect(res.json().items[0].title).toContain('13 h');
    await app.close();
  });
});
