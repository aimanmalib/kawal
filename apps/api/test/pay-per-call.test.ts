// Pay per call (decision 0075): which transfers pay for a call (successful, recent, enough QUSDC to the treasury), that a
// paid call passes a per-IP limit once and the same transfer never pays twice, what a rate-limited answer says about
// paying, and that the API wires the header in.
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Chain } from '../src/engine/chain.js';
import type { RpcCall } from '../src/engine/rpc.js';
import { RateLimiter } from '../src/http/rate-limit.js';
import type { Translate } from '../src/i18n.js';
import { checkPayment, PaidCallStore, paymentInfo, registerPayHeader } from '../src/plans/pay-per-call.js';

const config = loadConfig();
const info = paymentInfo(config);
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const PAYER = '0x1111111111111111111111111111111111111111';
const word = (a: string) => '0x' + a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
const amount = (n: bigint) => '0x' + n.toString(16).padStart(64, '0');
const hash = (n: number) => '0x' + n.toString(16).padStart(64, '0');

interface FakeTx {
  status?: string;
  block?: number;
  token?: string;
  to?: string;
  value?: bigint;
}

/** A chain where each hash in `txs` is a mined transaction; any other hash is not mined yet. */
function chainWith(txs: Record<string, FakeTx>, head = 5000): Chain {
  const rpc: RpcCall = async (_url, method, params) => {
    if (method === 'eth_blockNumber') return '0x' + head.toString(16);
    const tx = txs[(params[0] as string).toLowerCase()];
    if (!tx) return null;
    return {
      status: tx.status ?? '0x1',
      blockNumber: '0x' + (tx.block ?? head - 1).toString(16),
      logs: [{ address: tx.token ?? info.token, topics: [TRANSFER, word(PAYER), word(tx.to ?? info.payTo!)], data: amount(tx.value ?? BigInt(info.amount)) }],
    };
  };
  return new Chain('fake', rpc, 1000);
}

const terms = { token: info.token, payTo: info.payTo!, minAmount: BigInt(info.amount), maxAgeBlocks: info.maxAgeBlocks };

describe('checkPayment', () => {
  it('accepts a recent successful transfer of at least the price to the treasury', async () => {
    const r = await checkPayment(chainWith({ [hash(1)]: {} }), hash(1), terms);
    expect(r).toEqual({ ok: true, payer: PAYER, amount: BigInt(info.amount) });
  });

  it('refuses the rest, each with its reason', async () => {
    const chain = chainWith({
      [hash(2)]: { status: '0x0' },
      [hash(3)]: { value: BigInt(info.amount) - 1n },
      [hash(4)]: { to: PAYER },
      [hash(5)]: { token: PAYER },
      [hash(6)]: { block: 5000 - info.maxAgeBlocks - 1 },
    });
    expect(await checkPayment(chain, '0x1234', terms)).toEqual({ ok: false, reason: 'format' });
    expect(await checkPayment(chain, hash(9), terms)).toEqual({ ok: false, reason: 'pending' });
    expect(await checkPayment(chain, hash(2), terms)).toEqual({ ok: false, reason: 'failed' });
    expect(await checkPayment(chain, hash(3), terms)).toEqual({ ok: false, reason: 'tooSmall' });
    expect(await checkPayment(chain, hash(4), terms)).toEqual({ ok: false, reason: 'noTransfer' });
    expect(await checkPayment(chain, hash(5), terms)).toEqual({ ok: false, reason: 'noTransfer' });
    expect(await checkPayment(chain, hash(6), terms)).toEqual({ ok: false, reason: 'tooOld' });
  });
});

describe('the payment header', () => {
  const limitedApp = () => {
    const app = Fastify();
    app.decorateRequest('t', null as unknown as Translate);
    app.decorateRequest('limitsTimes', 1);
    app.addHook('onRequest', async (req) => {
      req.t = ((key: string) => key) as Translate;
    });
    registerPayHeader(app, { chain: chainWith({ [hash(1)]: {}, [hash(3)]: { value: 1n } }), store: new PaidCallStore(':memory:'), now: () => 0 }, config);
    const limiter = new RateLimiter(1, 60_000, 100, () => 0);
    app.get('/x', async (req, reply) => {
      const wait = limiter.take('one-ip', req.limitsTimes);
      if (wait > 0) return reply.code(429).send({ error: 'rate_limited', message: 'slow down' });
      return { ok: true };
    });
    return app;
  };

  it('lets a paid call past the limit once, and a rate-limited answer says how to pay', async () => {
    const app = limitedApp();
    expect((await app.inject({ url: '/x' })).statusCode).toBe(200);
    const limited = await app.inject({ url: '/x' });
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toEqual({ error: 'rate_limited', message: 'slow down', payment: info });
    const paid = await app.inject({ url: '/x', headers: { [info.header]: hash(1) } });
    expect(paid.statusCode).toBe(200);
    expect(paid.headers['x-kawal-paid']).toBe(hash(1));
    const again = await app.inject({ url: '/x', headers: { [info.header]: hash(1) } });
    expect(again.statusCode).toBe(402);
    expect(again.json()).toMatchObject({ error: 'payment_invalid', reason: 'used', payment: info });
  });

  it('answers 402 with the reason for a transfer that does not pay', async () => {
    const app = limitedApp();
    const small = await app.inject({ url: '/x', headers: { [info.header]: hash(3) } });
    expect(small.statusCode).toBe(402);
    expect(small.json()).toMatchObject({ error: 'payment_invalid', reason: 'tooSmall', message: 'errors.payment.tooSmall' });
  });
});

describe('the API', () => {
  it('reads the header when payments are on, and ignores it when they are off', async () => {
    const payments = { chain: chainWith({}), store: new PaidCallStore(':memory:') };
    const on = buildApp({ config, payments });
    const bad = await on.inject({ url: '/healthz', headers: { [info.header]: 'not-a-hash' } });
    expect(bad.statusCode).toBe(402);
    expect(bad.json()).toMatchObject({ reason: 'format', payment: { amount: '10000', symbol: 'QUSDC', chainId: 1990 } });
    const off = buildApp({ config: { ...config, limits: { ...config.limits, perCall: { ...config.limits.perCall, enabled: false } } }, payments });
    expect((await off.inject({ url: '/healthz', headers: { [info.header]: 'not-a-hash' } })).statusCode).toBe(200);
  });
});
