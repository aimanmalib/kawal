// Plans (decision 0069) offline: GET /v1/plans from config/pricing.json in English and Malay, GET /v1/plans/:owner
// read from a fake RPC that answers like KawalPlans would, with and without a contract address in config, the
// limits, the cache, the config checks, and the e2e fixtures the /plans page is tested with
// (UPDATE_PLANS_FIXTURES=1 rewrites them).
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeFunctionData, encodeAbiParameters, type Hex } from 'viem';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { defaultConfigDir, loadConfig, type Config } from '../src/config.js';
import { Chain } from '../src/engine/chain.js';
import { erc20Abi } from '../src/engine/abi.js';
import type { RpcCall } from '../src/engine/rpc.js';
import { buildOpenApi } from '../src/http/openapi.js';
import { createI18n } from '../src/i18n.js';
import { baseUnits } from '../src/plans/pricing.js';
import { plansAbi, PlansService } from '../src/plans/service.js';

const config = loadConfig();
const fixtures = fileURLToPath(new URL('../../../e2e/fixtures', import.meta.url));
const CONTRACT = '0x0000000000000000000000000000000000c0ffee';
const ACCOUNT = '0x4ddb5933824e9b77ad213eacca9f717eda3b0030';
const BLOCK = 12_000_000;
const NOW = Date.parse('2026-11-30T12:00:00Z');
const ENDED = 1_792_065_600; // 2026-10-15 12:00 UTC
const UNTIL = 1_798_632_000; // 2026-12-30 12:00 UTC
const qusdc = config.mainnet.tokens[config.pricing.token]!;
const ms = (key: string) => key.split('.').reduce<unknown>((n, p) => (n as Record<string, unknown>)[p], config.i18n.ms) as string;

/** The repository config with KawalPlans at `contract` (null = not deployed), whatever config/mainnet.json says today. */
const withPlans = (contract: string | null): Config => ({ ...config, mainnet: { ...config.mainnet, kawal: { ...config.mainnet.kawal, plans: contract } } });

interface ChainState {
  paidUntil?: Record<number, bigint>;
  active?: Record<number, boolean>;
  price?: Record<number, bigint>;
  balance?: bigint;
  down?: boolean;
}

/** Answers eth_blockNumber and the eth_calls KawalPlans and QUSDC would; anything else reverts. */
function fakeChain(state: ChainState = {}) {
  const calls: { fn: string; tag: string }[] = [];
  const word = (type: 'uint256' | 'bool', v: bigint | boolean) => encodeAbiParameters([{ type }], [v as never]);
  const rpc: RpcCall = async (_url, method, params) => {
    if (state.down) throw new Error('connect ECONNREFUSED');
    if (method === 'eth_blockNumber') return '0x' + BLOCK.toString(16);
    if (method !== 'eth_call') throw new Error(`unexpected ${method}`);
    const [call, tag] = params as [{ to: string; data: Hex }, string];
    if (call.to.toLowerCase() === qusdc.address.toLowerCase()) {
      const d = decodeFunctionData({ abi: erc20Abi, data: call.data });
      calls.push({ fn: d.functionName, tag });
      if (d.functionName === 'balanceOf' && String(d.args[0]).toLowerCase() === ACCOUNT) return word('uint256', state.balance ?? 100_000_000n);
      throw new Error('execution reverted');
    }
    if (call.to !== CONTRACT) throw new Error('execution reverted');
    const d = decodeFunctionData({ abi: plansAbi, data: call.data });
    calls.push({ fn: d.functionName, tag });
    const args = d.args as readonly unknown[];
    const plan = Number(d.functionName === 'price' ? args[0] : args[1]);
    if (d.functionName === 'paidUntil') return word('uint256', state.paidUntil?.[plan] ?? 0n);
    if (d.functionName === 'active') return word('bool', state.active?.[plan] ?? false);
    if (d.functionName === 'price') return word('uint256', state.price?.[plan] ?? baseUnits(config.pricing.plans[plan]!.price, qusdc.decimals)!);
    throw new Error('execution reverted');
  };
  return { rpc, calls };
}

function plansApp(contract: string | null, rpc: RpcCall, now: () => number = () => NOW) {
  const c = withPlans(contract);
  const service = new PlansService({ chain: new Chain('x', rpc, 1000), config: c, now });
  return buildApp({ config: c, plans: { service, resolve: async (label) => (label === 'alice' ? ACCOUNT : null) } });
}

describe('GET /v1/plans', () => {
  it('lists config/pricing.json with prices in QUSDC and base units, the period, token and treasury, open to any origin', async () => {
    const res = await plansApp(null, fakeChain().rpc).inject({ url: '/v1/plans' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('*');
    const body = res.json();
    expect(body).toMatchObject({
      chainId: config.mainnet.chainId,
      deployed: false,
      contract: null,
      treasury: config.mainnet.kawal.plansTreasury,
      token: { address: qusdc.address, symbol: 'QUSDC', decimals: 6 },
      period: { days: config.pricing.periodDays, seconds: config.pricing.periodDays * 86_400 },
    });
    expect(body.plans.map((p: { planId: number; id: string; price: number; priceBaseUnits: string; paid: boolean }) => [p.planId, p.id, p.price, p.priceBaseUnits, p.paid])).toEqual([
      [0, 'free', 0, '0', false],
      [1, 'builder', 25, '25000000', true],
      [2, 'wallet', 250, '250000000', true],
    ]);
    expect(body.plans[1]).toMatchObject({ name: 'Builder', for: config.pricing.plans[1]!.for, adds: config.pricing.plans[1]!.adds, limitsTimes: 10 });
  });

  it('words the plans in the language asked for and names the contract once it is deployed', async () => {
    const res = await plansApp(CONTRACT, fakeChain().rpc).inject({ url: '/v1/plans?lang=ms' });
    const body = res.json();
    expect(body).toMatchObject({ deployed: true, contract: CONTRACT });
    expect(body.plans.map((p: { name: string }) => p.name)).toEqual(config.pricing.plans.map((p) => ms(`web.plans.items.${p.id}.name`)));
    expect(body.plans[0].adds).toBe(ms('web.plans.items.free.adds'));
  });

  it('keeps the English words of each plan equal to config/pricing.json', () => {
    const en = createI18n(config.i18n).translator('en');
    for (const p of config.pricing.plans) {
      expect(en(`web.plans.items.${p.id}.for`), p.id).toBe(p.for);
      if (p.adds) expect(en(`web.plans.items.${p.id}.adds`), p.id).toBe(p.adds);
    }
  });
});

describe('GET /v1/plans/:owner', () => {
  it('answers deployed: false without reading the chain while config has no contract address', async () => {
    const chain = fakeChain();
    const app = plansApp(null, chain.rpc);
    const res = await app.inject({ url: `/v1/plans/${ACCOUNT.toUpperCase().replace('0X', '0x')}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(res.json()).toEqual({ deployed: false, account: ACCOUNT, name: null });
    expect(chain.calls).toEqual([]);
    expect((await app.inject({ url: `/v1/plans/alice.${config.mainnet.names.tld}` })).json()).toEqual({ deployed: false, account: ACCOUNT, name: `alice.${config.mainnet.names.tld}` });
  });

  it('reads paidUntil, active and price for each paid plan and the QUSDC balance, all at one block', async () => {
    const chain = fakeChain({ paidUntil: { 1: BigInt(ENDED), 2: BigInt(UNTIL) }, active: { 2: true }, balance: 12_500_000n });
    const res = await plansApp(CONTRACT, chain.rpc).inject({ url: `/v1/plans/${ACCOUNT}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      deployed: true,
      contract: CONTRACT,
      account: ACCOUNT,
      name: null,
      block: BLOCK,
      current: 'wallet',
      balance: '12500000',
      checkedAt: NOW,
      plans: [
        { planId: 1, id: 'builder', paidUntil: ENDED, active: false, price: '25000000' },
        { planId: 2, id: 'wallet', paidUntil: UNTIL, active: true, price: '250000000' },
      ],
    });
    expect(chain.calls.map((c) => c.fn).sort()).toEqual(['active', 'active', 'balanceOf', 'paidUntil', 'paidUntil', 'price', 'price']);
    expect(new Set(chain.calls.map((c) => c.tag))).toEqual(new Set(['0x' + BLOCK.toString(16)]));
  });

  it('names the free plan as current when no paid plan is active, and shows a price the contract changed', async () => {
    const chain = fakeChain({ price: { 1: 30_000_000n } });
    const body = (await plansApp(CONTRACT, chain.rpc).inject({ url: `/v1/plans/alice.${config.mainnet.names.tld}` })).json();
    expect(body).toMatchObject({ current: 'free', account: ACCOUNT, name: `alice.${config.mainnet.names.tld}` });
    expect(body.plans[0]).toMatchObject({ id: 'builder', price: '30000000', paidUntil: 0, active: false });
  });

  it('rejects bad input and unknown names, and answers 503 when KawalPlans cannot be read', async () => {
    const app = plansApp(CONTRACT, fakeChain().rpc);
    const bad = await app.inject({ url: '/v1/plans/0x1234?lang=ms' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ error: 'invalid_request', message: ms('errors.invalidOwner').replace('{tld}', config.mainnet.names.tld) });
    expect((await app.inject({ url: `/v1/plans/bob.${config.mainnet.names.tld}` })).statusCode).toBe(404);
    // The RPC is down; then the configured address is not KawalPlans, so every call to it reverts.
    const broken = [
      [CONTRACT, fakeChain({ down: true }).rpc],
      ['0x00000000000000000000000000000000000dead0', fakeChain().rpc],
    ] as const;
    for (const [contract, rpc] of broken) {
      const res = await plansApp(contract, rpc).inject({ url: `/v1/plans/${ACCOUNT}?lang=ms` });
      expect(res.statusCode).toBe(503);
      expect(res.headers['retry-after']).toBe('30');
      expect(res.json()).toEqual({ error: 'plans_unavailable', message: ms('errors.plansUnavailable') });
    }
  });

  it('limits lookups per IP', async () => {
    const app = plansApp(CONTRACT, fakeChain().rpc);
    const codes: number[] = [];
    for (let i = 0; i <= config.limits.plans.perMinutePerIp; i++) codes.push((await app.inject({ url: `/v1/plans/${ACCOUNT}` })).statusCode);
    expect(codes.at(-1)).toBe(429);
    expect(codes.slice(0, -1).every((c) => c === 200)).toBe(true);
    const limited = await app.inject({ url: `/v1/plans/${ACCOUNT}` });
    expect(limited.json().error).toBe('rate_limited');
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('answers from its cache for plans.cacheSeconds, then reads the chain again', async () => {
    let now = NOW;
    const chain = fakeChain();
    const app = plansApp(CONTRACT, chain.rpc, () => now);
    await app.inject({ url: `/v1/plans/${ACCOUNT}` });
    const first = chain.calls.length;
    now += config.limits.plans.cacheSeconds * 1000 - 1;
    await app.inject({ url: `/v1/plans/${ACCOUNT.toUpperCase().replace('0X', '0x')}` });
    expect(chain.calls.length).toBe(first);
    now += 1;
    expect((await app.inject({ url: `/v1/plans/${ACCOUNT}` })).json().checkedAt).toBe(now);
    expect(chain.calls.length).toBe(first * 2);
  });

  it('is documented in /openapi.json under its own tag with the limit from limits.json', () => {
    const doc = buildOpenApi(config, createI18n(config.i18n).translator('en'), 'test') as { paths: Record<string, Record<string, { tags: string[]; 'x-rate-limit'?: unknown }>> };
    expect(doc.paths['/v1/plans']!.get!.tags).toEqual(['plans']);
    expect(doc.paths['/v1/plans/{owner}']!.get!['x-rate-limit']).toEqual({ perMinute: config.limits.plans.perMinutePerIp });
  });
});

describe('config/pricing.json', () => {
  const temps: string[] = [];
  afterEach(() => {
    for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const edited = (file: string, change: (data: Record<string, unknown>) => void) => {
    const dir = mkdtempSync(join(tmpdir(), 'kawal-plans-'));
    temps.push(dir);
    cpSync(defaultConfigDir({}), dir, { recursive: true });
    const data = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Record<string, unknown>;
    change(data);
    writeFileSync(join(dir, file), JSON.stringify(data));
    return dir;
  };
  type Plans = { plans: { id: string; price: number }[] };

  it('needs a token whose symbol is the currency, prices that fit its decimals, unique ids and English words', () => {
    expect(() => loadConfig(edited('pricing.json', (p) => (p.token = 'weth')))).toThrow(/pricing\.json token/);
    expect(() => loadConfig(edited('pricing.json', (p) => ((p as unknown as Plans).plans[1]!.price = 0.0000001)))).toThrow(/plans\.1\.price/);
    expect(() => loadConfig(edited('pricing.json', (p) => ((p as unknown as Plans).plans[2]!.id = 'builder')))).toThrow(/appears twice/);
    expect(() => loadConfig(edited('pricing.json', (p) => ((p as unknown as Plans).plans[2]!.id = 'team')))).toThrow(/web\.plans\.items\.team\.name/);
    expect(() => loadConfig(edited('mainnet.json', (m) => ((m.kawal as Record<string, unknown>).plans = '0x1234')))).toThrow(/kawal\.plans/);
  });

  it('turns whole-token prices into base units without floating point', () => {
    expect(baseUnits(25, 6)).toBe(25_000_000n);
    expect(baseUnits(0.1, 6)).toBe(100_000n);
    expect(baseUnits(2.5, 18)).toBe(2_500_000_000_000_000_000n);
    expect(baseUnits(0.1234567, 6)).toBeNull();
  });
});

describe('e2e fixtures', () => {
  it('match what the API answers, so the /plans page is tested with real shapes', async () => {
    const closed = plansApp(null, fakeChain().rpc);
    const answers: Record<string, unknown> = {};
    for (const lang of Object.keys(config.i18n)) answers[`plans-${lang}`] = (await closed.inject({ url: `/v1/plans?lang=${lang}` })).json();
    const open = plansApp(CONTRACT, fakeChain({ paidUntil: { 1: BigInt(ENDED) } }).rpc);
    answers['plans-account'] = (await open.inject({ url: `/v1/plans/${ACCOUNT}` })).json();
    for (const [name, body] of Object.entries(answers)) {
      const file = join(fixtures, `${name}.json`);
      if (process.env.UPDATE_PLANS_FIXTURES === '1') writeFileSync(file, JSON.stringify(body, null, 2) + '\n');
      expect(JSON.parse(readFileSync(file, 'utf8')), file).toEqual(body);
    }
  });
});
