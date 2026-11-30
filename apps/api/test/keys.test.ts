// API keys for paid plans (decision 0073) offline, with viem local accounts signing and the KawalPlans read mocked:
// the message to sign, a good signature, another account's signature, a message for another account, an expired,
// changed or replayed message, active and inactive plans, only the key's hash on disk, one key per account, the
// per-IP limits multiplied by the plan's limitsTimes for a live key, 401 for an unknown or ended key, and the switch.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { decodeFunctionData, encodeAbiParameters, getAddress, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { Chain } from '../src/engine/chain.js';
import type { RpcCall } from '../src/engine/rpc.js';
import { createI18n } from '../src/i18n.js';
import { keyHash, KeyStore } from '../src/plans/key-store.js';
import { plansAbi, PlansService, type AccountPlans } from '../src/plans/service.js';

const config = loadConfig();
const CONTRACT = '0x0000000000000000000000000000000000c0ffee';
const NOW = Date.parse('2026-11-30T12:00:00Z');
const UNTIL = 1_798_632_000; // 2026-12-30 12:00 UTC
const SECRET = Buffer.alloc(32, 7);
const HEADER = config.limits.keys.header;
const TTL = config.limits.keys.challengeSeconds;
const en = createI18n(config.i18n).translator('en');
const ms = createI18n(config.i18n).translator('ms');
const builder = config.pricing.plans.findIndex((p) => p.id === 'builder');
const wallet = config.pricing.plans.findIndex((p) => p.id === 'wallet');

/** The repository config with KawalPlans deployed, `plansPerMinute` per IP on /v1/plans/:owner and keys switched on or off. */
const configWith = (o: { plansPerMinute?: number; enabled?: boolean } = {}): Config => ({
  ...config,
  mainnet: { ...config.mainnet, kawal: { ...config.mainnet.kawal, plans: CONTRACT } },
  limits: {
    ...config.limits,
    plans: { ...config.limits.plans, perMinutePerIp: o.plansPerMinute ?? config.limits.plans.perMinutePerIp },
    keys: { ...config.limits.keys, enabled: o.enabled ?? true },
  },
});

/** What PlansService.get answers for any account: `active` = plan id → paidUntil (Unix seconds). */
function fakePlans(active: Record<number, number>, down: boolean, clock: { now: number }) {
  const reads: string[] = [];
  const service = {
    async get(owner: string): Promise<AccountPlans> {
      reads.push(owner);
      if (down) throw new Error('plans: plan 1 unreadable');
      const plans = config.pricing.plans.flatMap((p, planId) =>
        p.price === 0 ? [] : [{ planId, id: p.id, paidUntil: active[planId] ?? 0, active: (active[planId] ?? 0) * 1000 > clock.now, price: '0' }],
      );
      return { contract: CONTRACT, account: owner.toLowerCase(), block: 1, current: 'free', balance: '0', plans, checkedAt: clock.now };
    },
  };
  return { service, reads };
}

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function keysApp(o: { active?: Record<number, number>; down?: boolean; cfg?: Config } = {}) {
  const clock = { now: NOW };
  const dir = mkdtempSync(join(tmpdir(), 'kawal-keys-'));
  dirs.push(dir);
  const store = new KeyStore(join(dir, 'keys.sqlite'), () => clock.now);
  const plans = fakePlans(o.active ?? { [builder]: UNTIL }, o.down ?? false, clock);
  const app = buildApp({ config: o.cfg ?? configWith(), plans: { service: plans.service, resolve: async () => null }, keys: { store, secret: SECRET, now: () => clock.now } });
  return { app, store, dir, plans, clock };
}

type App = ReturnType<typeof keysApp>['app'];
const someone = () => privateKeyToAccount(generatePrivateKey());

async function challenge(app: App, account: string, lang = 'en'): Promise<{ message: string; nonce: string; expiresAt: string; account: string }> {
  const res = await app.inject({ url: `/v1/keys/challenge?account=${account}&lang=${lang}` });
  expect(res.statusCode).toBe(200);
  return res.json();
}

const post = (app: App, payload: object, lang = 'en') => app.inject({ method: 'POST', url: `/v1/keys?lang=${lang}`, payload });

/** Asks for a message as `holder`, signs it with `signer` and posts it. */
async function getKey(app: App, holder: PrivateKeyAccount, signer: PrivateKeyAccount = holder) {
  const { message } = await challenge(app, holder.address);
  return post(app, { account: holder.address, message, signature: await signer.signMessage({ message }) });
}

describe('GET /v1/keys/challenge', () => {
  it('returns a Sign-In with Ethereum message for the account, the site and chain 1990, valid at most ten minutes', async () => {
    const { app } = keysApp();
    const who = someone();
    const res = await app.inject({ url: `/v1/keys/challenge?account=${who.address.toLowerCase()}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const c = res.json();
    const host = new URL(config.share.origin).host;
    expect(c.account).toBe(who.address.toLowerCase());
    expect(c.nonce).toMatch(/^[0-9a-f]{48}$/);
    expect(Date.parse(c.expiresAt) - NOW).toBe(TTL * 1000);
    expect(TTL).toBeLessThanOrEqual(600);
    expect(c.message).toBe(
      [
        `${host} wants you to sign in with your Ethereum account:`,
        getAddress(who.address),
        '',
        en('api.keys.statement'),
        '',
        `URI: ${config.share.origin}`,
        'Version: 1',
        `Chain ID: ${config.mainnet.chainId}`,
        `Nonce: ${c.nonce}`,
        `Issued At: ${new Date(NOW).toISOString()}`,
        `Expiration Time: ${c.expiresAt}`,
      ].join('\n'),
    );
    expect((await challenge(app, who.address, 'ms')).message).toContain(ms('api.keys.statement'));
    const twice = await challenge(app, who.address);
    expect(twice.nonce).not.toBe(c.nonce);
  });

  it('refuses an account that is not an address, in the language asked for', async () => {
    const { app } = keysApp();
    for (const q of ['', '?account=alice.qie', '?account=0x1234']) {
      const res = await app.inject({ url: `/v1/keys/challenge${q}${q ? '&' : '?'}lang=ms` });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid_request', message: ms('errors.key.invalidAccount') });
    }
  });
});

describe('POST /v1/keys', () => {
  it('gives an account with an active paid plan a key once, and stores only its SHA-256', async () => {
    const { app, dir, plans } = keysApp({ active: { [builder]: UNTIL } });
    const who = someone();
    const res = await getKey(app, who);
    expect(res.statusCode).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.json();
    expect(body).toEqual({ key: body.key, header: HEADER, account: who.address.toLowerCase(), plan: 'builder', planId: builder, limitsTimes: 10, paidUntil: UNTIL });
    expect(body.key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(body.key, 'base64url')).toHaveLength(32);
    expect(plans.reads).toEqual([who.address]);

    const db = new DatabaseSync(join(dir, 'keys.sqlite'), { readOnly: true });
    const rows = db.prepare('SELECT * FROM api_keys').all() as Record<string, unknown>[];
    db.close();
    expect(rows).toEqual([{ lookup: keyHash(body.key).slice(0, 16), hash: keyHash(body.key), account: who.address.toLowerCase(), plan_id: builder, paid_until: UNTIL, created_at: NOW }]);
    // The key itself is nowhere on disk: not in the database, not in its write-ahead log.
    for (const f of readdirSync(dir)) expect(readFileSync(join(dir, f)).includes(Buffer.from(body.key)), f).toBe(false);
  });

  it('takes the highest active plan, and its end', async () => {
    const { app } = keysApp({ active: { [builder]: UNTIL, [wallet]: UNTIL - 86_400 } });
    const res = await getKey(app, someone());
    expect(res.json()).toMatchObject({ plan: 'wallet', planId: wallet, limitsTimes: 50, paidUntil: UNTIL - 86_400 });
  });

  it('reads the plan through the real plans service, from eth_calls answered like KawalPlans', async () => {
    const qusdc = config.mainnet.tokens[config.pricing.token]!.address.toLowerCase();
    const word = (type: 'uint256' | 'bool', v: bigint | boolean) => encodeAbiParameters([{ type }], [v as never]);
    for (const active of [true, false]) {
      const asked: string[] = [];
      const rpc: RpcCall = async (_url, method, params) => {
        if (method === 'eth_blockNumber') return '0x10';
        const [call] = params as [{ to: string; data: Hex }];
        if (call.to.toLowerCase() === qusdc) return word('uint256', 0n);
        const d = decodeFunctionData({ abi: plansAbi, data: call.data });
        const args = d.args as readonly unknown[];
        if (d.functionName !== 'price') asked.push(String(args[0]).toLowerCase());
        const plan = Number(d.functionName === 'price' ? args[0] : args[1]);
        if (d.functionName === 'paidUntil') return word('uint256', plan === builder ? BigInt(UNTIL) : 0n);
        if (d.functionName === 'active') return word('bool', active && plan === builder);
        return word('uint256', 25_000_000n);
      };
      const cfg = configWith();
      const service = new PlansService({ chain: new Chain('x', rpc, 1000), config: cfg, now: () => NOW });
      const app = buildApp({ config: cfg, plans: { service, resolve: async () => null }, keys: { store: new KeyStore(':memory:', () => NOW), secret: SECRET, now: () => NOW } });
      const who = someone();
      const res = await getKey(app, who);
      expect(res.statusCode, `active: ${active}`).toBe(active ? 201 : 403);
      if (active) expect(res.json()).toMatchObject({ plan: 'builder', planId: builder, limitsTimes: 10, paidUntil: UNTIL });
      expect(new Set(asked)).toEqual(new Set([who.address.toLowerCase()]));
    }
  });

  it('refuses a signature made by another account', async () => {
    const { app, plans } = keysApp();
    const res = await getKey(app, someone(), someone());
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'bad_signature', message: en('errors.key.badSignature') });
    expect(plans.reads).toEqual([]);
  });

  it('refuses a message written for another account, even signed by that account', async () => {
    const { app } = keysApp();
    const [a, b] = [someone(), someone()];
    const { message } = await challenge(app, a.address);
    const res = await post(app, { account: b.address, message, signature: await a.signMessage({ message }) }, 'ms');
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'wrong_account', message: ms('errors.key.wrongAccount') });
  });

  it('refuses an expired message, and one the server did not write or that was changed', async () => {
    const { app, clock } = keysApp();
    const who = someone();
    const { message } = await challenge(app, who.address);
    clock.now += TTL * 1000;
    const late = await post(app, { account: who.address, message, signature: await who.signMessage({ message }) });
    expect(late.statusCode).toBe(401);
    expect(late.json()).toEqual({ error: 'message_expired', message: en('errors.key.messageExpired', { minutes: TTL / 60 }) });

    // Pushing the expiry out breaks the server's HMAC in the nonce, whoever signs it.
    const fresh = await challenge(app, who.address);
    const later = fresh.message.replace(/Expiration Time: .*$/, `Expiration Time: ${new Date(clock.now + 3_600_000).toISOString()}`);
    const other = fresh.message.replace(en('api.keys.statement'), ms('api.keys.statement'));
    const forged = fresh.message.replace(/Nonce: \w+/, `Nonce: ${'0'.repeat(48)}`);
    for (const message of [later, other, forged, fresh.message + '\nResources:\n- https://example.com', 'hello']) {
      const res = await post(app, { account: who.address, message, signature: await who.signMessage({ message }) });
      expect(res.statusCode, message).toBe(401);
      expect(res.json().error).toBe('bad_message');
    }
  });

  it('accepts a signed message once: a replay gets no second key', async () => {
    const { app } = keysApp();
    const who = someone();
    const { message } = await challenge(app, who.address);
    const payload = { account: who.address, message, signature: await who.signMessage({ message }) };
    expect((await post(app, payload)).statusCode).toBe(201);
    const again = await post(app, payload);
    expect(again.statusCode).toBe(401);
    expect(again.json()).toEqual({ error: 'message_used', message: en('errors.key.messageUsed') });
  });

  it('answers 403 without an active paid plan, 503 when KawalPlans cannot be read, and 400 for a malformed body', async () => {
    const ended = keysApp({ active: { [builder]: Math.floor(NOW / 1000) - 1 } });
    const res = await getKey(ended.app, someone());
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'no_plan', message: en('errors.key.noPlan') });

    const none = keysApp({ active: {} });
    const who = someone();
    const { message } = await challenge(none.app, who.address, 'ms');
    const inMalay = await post(none.app, { account: who.address, message, signature: await who.signMessage({ message }) }, 'ms');
    expect(inMalay.statusCode).toBe(403);
    expect(inMalay.json().message).toBe(ms('errors.key.noPlan'));

    const down = await getKey(keysApp({ down: true }).app, someone());
    expect(down.statusCode).toBe(503);
    expect(down.json().error).toBe('plans_unavailable');

    const notDeployed = keysApp({ cfg: { ...configWith(), mainnet: { ...config.mainnet, kawal: { ...config.mainnet.kawal, plans: null } } } });
    expect((await getKey(notDeployed.app, someone())).statusCode).toBe(403);
    expect(notDeployed.plans.reads).toEqual([]);

    const { app } = keysApp();
    for (const payload of [{}, { account: who.address, message: 'x' }, { account: who.address, message: 'x', signature: '0x12' }, { account: 'bob', message: 'x', signature: '0x' + '1'.repeat(130) }]) {
      const bad = await post(app, payload);
      expect(bad.statusCode).toBe(400);
      expect(bad.json()).toEqual({ error: 'invalid_request', message: en('errors.key.invalidRequest') });
    }
  });

  it('keeps one key per account: a new key turns the older one off', async () => {
    const { app } = keysApp();
    const who = someone();
    const first = (await getKey(app, who)).json().key as string;
    const second = (await getKey(app, who)).json().key as string;
    expect(second).not.toBe(first);
    expect((await app.inject({ url: '/v1/plans', headers: { [HEADER]: second } })).statusCode).toBe(200);
    expect((await app.inject({ url: '/v1/plans', headers: { [HEADER]: first } })).statusCode).toBe(401);
  });

  it('limits both routes per IP', async () => {
    const { app } = keysApp();
    const who = someone();
    const n = config.limits.keys.perMinutePerIp;
    for (let i = 0; i < n; i++) expect((await app.inject({ url: `/v1/keys/challenge?account=${who.address}`, remoteAddress: '10.9.9.9' })).statusCode).toBe(200);
    const res = await app.inject({ url: `/v1/keys/challenge?account=${who.address}`, remoteAddress: '10.9.9.9' });
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toBe('rate_limited');
    const posted = await app.inject({ method: 'POST', url: '/v1/keys', payload: { account: who.address, message: 'x', signature: '0x' + '1'.repeat(130) }, remoteAddress: '10.9.9.9' });
    expect(posted.statusCode).toBe(429);
  });
});

describe('the key header', () => {
  it('multiplies a per-IP limit by the plan of a live key; without a key the limit is unchanged', async () => {
    const { app } = keysApp({ cfg: configWith({ plansPerMinute: 2 }) });
    const key = (await getKey(app, someone())).json().key as string;
    const read = (ip: string, headers: Record<string, string> = {}) => app.inject({ url: `/v1/plans/${CONTRACT}`, remoteAddress: ip, headers });

    for (let i = 0; i < 2; i++) expect((await read('10.0.0.1')).statusCode).toBe(200);
    expect((await read('10.0.0.1')).statusCode).toBe(429);

    for (let i = 0; i < 2 * 10; i++) {
      const res = await read('10.0.0.2', { [HEADER]: key });
      expect(res.statusCode, `request ${i + 1}`).toBe(200);
      expect(res.headers['x-kawal-limits-times']).toBe('10');
    }
    expect((await read('10.0.0.2', { [HEADER]: key })).statusCode).toBe(429);
  });

  it('answers 401 for an unknown key and for a key whose plan has ended, in the language asked for', async () => {
    const { app, clock } = keysApp();
    const unknown = await app.inject({ url: '/v1/plans?lang=ms', headers: { [HEADER]: 'A'.repeat(43) } });
    expect(unknown.statusCode).toBe(401);
    expect(unknown.json()).toEqual({ error: 'invalid_key', message: ms('errors.key.unknown', { header: HEADER }) });
    expect((await app.inject({ url: '/v1/plans', headers: { [HEADER]: '' } })).statusCode).toBe(401);

    const key = (await getKey(app, someone())).json().key as string;
    expect((await app.inject({ url: '/v1/plans', headers: { [HEADER]: key } })).statusCode).toBe(200);
    clock.now = UNTIL * 1000;
    const ended = await app.inject({ url: '/v1/plans', headers: { [HEADER]: key } });
    expect(ended.statusCode).toBe(401);
    expect(ended.json()).toEqual({ error: 'key_expired', message: en('errors.key.ended', { header: HEADER, date: '2026-12-30 12:00 UTC' }) });
  });

  it('is ignored, and the key routes are gone, while keys.enabled is false', async () => {
    const { app } = keysApp({ cfg: configWith({ enabled: false }) });
    expect((await app.inject({ url: '/v1/keys/challenge?account=' + CONTRACT })).statusCode).toBe(404);
    expect((await app.inject({ url: '/v1/plans', headers: { [HEADER]: 'A'.repeat(43) } })).statusCode).toBe(200);
  });
});

describe('KeyStore', () => {
  it('finds a key only by the key itself and forgets used nonces once they expire', () => {
    const clock = { now: NOW };
    const store = new KeyStore(':memory:', () => clock.now);
    const key = store.issue('0xAbC0000000000000000000000000000000000001', builder, UNTIL);
    expect(store.find(key)).toEqual({ account: '0xabc0000000000000000000000000000000000001', planId: builder, paidUntil: UNTIL });
    expect(store.find(keyHash(key))).toBeNull();
    expect(store.find(key.slice(0, -1) + (key.endsWith('A') ? 'B' : 'A'))).toBeNull();
    expect(store.useNonce('n1', NOW + 1000)).toBe(true);
    expect(store.useNonce('n1', NOW + 1000)).toBe(false);
    clock.now += 1000;
    expect(store.useNonce('n1', NOW + 5000)).toBe(true);
    store.close();
  });
});
