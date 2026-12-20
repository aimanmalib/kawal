import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { JobTimeoutError, PoolBusyError, PoolUnavailableError } from '../src/engine/pool.js';

const config = loadConfig();
let app: FastifyInstance;

beforeAll(async () => {
  app = buildApp({ config, version: 'abc1234', pool: { stats: () => ({ size: 2, ready: 2, busy: 0, queued: 0, revivingInMs: null }) } });
  const errors: Record<string, Error> = {
    busy: new PoolBusyError('x'),
    timeout: new JobTimeoutError('x'),
    down: new PoolUnavailableError('x'),
    boom: new Error('secret detail'),
  };
  app.get('/test/throw/:kind', async (req) => {
    throw errors[(req.params as { kind: string }).kind];
  });
  await app.ready();
});
afterAll(() => app.close());

describe('api app', () => {
  it('reports health with version, chain and pool state', async () => {
    const res = await app.inject('/healthz');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      ok: true,
      version: 'abc1234',
      chainId: 1990,
      pool: { size: 2, ready: 2, busy: 0, queued: 0, revivingInMs: null },
    });
  });

  it('serves each language file and 404s unknown ones', async () => {
    const ms = await app.inject('/v1/i18n/ms');
    expect(ms.json().messages).toEqual(config.i18n.ms);
    expect(ms.json().locales).toEqual(expect.arrayContaining(['en', 'ms']));
    expect((await app.inject('/v1/i18n/xx')).statusCode).toBe(404);
  });

  it('maps pool errors to 429 / 504 / 503 with translated text', async () => {
    const busy = await app.inject({ url: '/test/throw/busy', headers: { 'accept-language': 'ms' } });
    expect(busy.statusCode).toBe(429);
    expect(busy.headers['retry-after']).toBeDefined();
    expect(busy.json().error).toBe('queue_full');
    expect(busy.json().message).toBe((config.i18n.ms!.errors as Record<string, string>).queueFull);

    const timeout = await app.inject('/test/throw/timeout?lang=en');
    expect(timeout.statusCode).toBe(504);
    expect(timeout.json().message).toContain(String(config.limits.simulate.timeoutMs / 1000));

    expect((await app.inject('/test/throw/down')).statusCode).toBe(503);
  });

  it('hides internal error details', async () => {
    const res = await app.inject('/test/throw/boom');
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('secret detail');
  });

  it('answers unknown routes with a translated 404', async () => {
    const res = await app.inject({ url: '/nope', headers: { 'accept-language': 'ms-MY' } });
    expect(res.statusCode).toBe(404);
    expect(res.json().message).toBe((config.i18n.ms!.errors as Record<string, string>).notFound);
  });
});
