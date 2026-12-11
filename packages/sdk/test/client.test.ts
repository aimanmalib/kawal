import { describe, expect, it } from 'vitest';
import { createKawal, KawalError, stripTrailingSlashes, toQuantity } from '../src/client.js';
import { FROM, TOKEN } from './fixtures.js';

interface Seen {
  url: string;
  method: string;
  body: unknown;
}

function fakeFetch(status: number, answer: unknown, seen: Seen[] = []): typeof fetch {
  return (async (input: URL | RequestInfo, init?: RequestInit) => {
    seen.push({ url: String(input), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(answer), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

describe('stripTrailingSlashes', () => {
  it('drops every trailing slash and nothing else', () => {
    expect(stripTrailingSlashes('https://api.example///')).toBe('https://api.example');
    expect(stripTrailingSlashes('https://api.example/v1')).toBe('https://api.example/v1');
    expect(stripTrailingSlashes('///')).toBe('');
    expect(stripTrailingSlashes('')).toBe('');
  });

  it('stays linear on a long run of slashes that does not end the string', () => {
    // The old /\/+$/ regex took over a second on this input (quadratic backtracking).
    const input = '/'.repeat(20_000) + 'x';
    const started = performance.now();
    expect(stripTrailingSlashes(input)).toBe(input);
    expect(performance.now() - started).toBeLessThan(250);
  });
});

describe('createKawal', () => {
  it('posts a transaction to /v1/simulate with value as a hex quantity and the chosen language', async () => {
    const seen: Seen[] = [];
    const k = createKawal({ baseUrl: 'https://api.example/', lang: 'ms', fetch: fakeFetch(200, { block: 7 }, seen) });
    const out = await k.simulate({ from: FROM, to: TOKEN, value: 10n ** 18n });
    expect(out).toEqual({ block: 7 });
    expect(seen[0]).toEqual({
      url: 'https://api.example/v1/simulate?lang=ms',
      method: 'POST',
      body: { from: FROM, to: TOKEN, data: '0x', value: '0xde0b6b3a7640000' },
    });
  });

  it('builds the GET paths for token, approvals, lend, status and encodes names', async () => {
    const seen: Seen[] = [];
    const k = createKawal({ fetch: fakeFetch(200, {}, seen) });
    await k.checkToken(TOKEN);
    await k.approvals('alice.qie');
    await k.lendHealth(FROM);
    await k.status();
    await k.quoteGuardedSwap({ from: FROM, tokenOut: TOKEN, amountIn: 5n });
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual([
      `GET https://kawal.sasateguh.com/v1/token/${TOKEN}`,
      'GET https://kawal.sasateguh.com/v1/approvals/alice.qie',
      `GET https://kawal.sasateguh.com/v1/lend/${FROM}`,
      'GET https://kawal.sasateguh.com/v1/status',
      'POST https://kawal.sasateguh.com/v1/swap/quote',
    ]);
    expect(seen[4]?.body).toEqual({ from: FROM, tokenOut: TOKEN, amountIn: '5' });
  });

  it('turns an error answer into KawalError with status and code', async () => {
    const k = createKawal({ fetch: fakeFetch(429, { error: 'queue_full', message: 'Busy' }) });
    await expect(k.status()).rejects.toMatchObject({ name: 'KawalError', status: 429, code: 'queue_full', message: 'Busy' });
  });

  it('gives up after timeoutMs with code "timeout"', async () => {
    const hang = ((_: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as typeof fetch;
    const k = createKawal({ fetch: hang, timeoutMs: 20 });
    const err = await k.status().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KawalError);
    expect(err).toMatchObject({ status: 0, code: 'timeout' });
  });

  it('accepts bigint, number, decimal and hex values and refuses negatives', () => {
    expect([toQuantity(255n), toQuantity(255), toQuantity('255'), toQuantity('0xff')]).toEqual(['0xff', '0xff', '0xff', '0xff']);
    expect(() => toQuantity(-1n)).toThrow(RangeError);
  });
});
