// GET /v1/token/:a and GET /v1/tokens replayed from a recorded QIE mainnet fork (test/fixtures/token-live.json).
import { encodeErrorResult, parseAbi, toFunctionSelector } from 'viem';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { TOKEN_CASES, type TokenCase } from './token-cases.js';
import { config, replayTokenService, tokenFixture, type Override } from './token-replay.js';

const SELL = toFunctionSelector('function swapExactTokensForETHSupportingFeeOnTransferTokens(uint256,uint256,address[],address,uint256)').slice(2);

async function get(name: TokenCase, opts: { override?: Override; lang?: string } = {}) {
  const { service } = replayTokenService(name, opts);
  const app = buildApp({ config, tokens: service });
  const res = await app.inject({ method: 'GET', url: `/v1/token/${TOKEN_CASES[name]}${opts.lang ? `?lang=${opts.lang}` : ''}` });
  return { res, body: res.json(), service, app };
}

// The sell transaction is rejected the way a token that blocks selling rejects it.
const blockSell: Override = (key) =>
  key.startsWith('eth_sendTransaction') && key.includes(SELL)
    ? { error: { code: 3, message: 'eth_sendTransaction: execution reverted', data: encodeErrorResult({ abi: parseAbi(['error Error(string)']), errorName: 'Error', args: ['TRANSFER_BLOCKED'] }) } }
    : undefined;

describe('GET /v1/token/:address (recorded fork)', () => {
  it('buys, transfers and sells through the WQIE pool and reports the block and taxes', async () => {
    const { res, body } = await get('direct');
    expect(res.statusCode).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(body).toMatchObject({ token: TOKEN_CASES.direct, chainId: 1990, block: tokenFixture.block, cached: false });
    expect(body.route.path).toEqual([config.mainnet.tokens.wqie!.address.toLowerCase(), TOKEN_CASES.direct]);
    expect(BigInt(body.route.amountInWei)).toBeLessThanOrEqual(BigInt(config.limits.tokenCheck.maxBuyWei));
    for (const leg of [body.trip.buy, body.trip.transfer, body.trip.sell]) {
      expect(leg.ok).toBe(true);
      expect(leg.taxBps).toBeGreaterThanOrEqual(0);
      expect(BigInt(leg.received)).toBeGreaterThan(0n);
    }
    expect(body.trip.sellable).toBe(true);
    expect(body.maxTaxBps).toBe(Math.max(body.trip.buy.taxBps, body.trip.transfer.taxBps, body.trip.sell.taxBps));
    expect(body.facts.decimals).toBeTypeOf('number');
    expect(body.facts.topHolders.length).toBeLessThanOrEqual(config.limits.tokenCheck.topHolders);
    expect(body.facts.topHolders.map((h: { address: string }) => h.address)).not.toContain(body.route.pair);
    expect(body.reportHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect([1, 2, 3]).toContain(body.verdict);
    for (const r of body.reasons) expect(r.text).toBeTypeOf('string');
    expect(body.verdictLabel).toBe(config.i18n.en!.token && (config.i18n.en!.token as { verdict: Record<string, string> }).verdict[String(body.verdict)]);
  });

  it('gives the same report hash for the same token at the same block', async () => {
    const a = (await get('direct')).body;
    const b = (await get('direct', { lang: 'ms' })).body;
    expect(b.reportHash).toBe(a.reportHash);
    expect(b.verdictLabel).not.toBe(a.verdictLabel);
  });

  it('measures no tax on the QUSDC stable and finds nothing to flag', async () => {
    const { body } = await get('stable');
    expect(body.maxTaxBps).toBe(0);
    expect(body.trip.sellable).toBe(true);
    expect(body.verdict).toBe(1);
    expect(body.reasons).toEqual([]);
  });

  it('reports static facts only when there is no pool to trade against', async () => {
    const { body } = await get('base');
    expect(body.route).toBeNull();
    expect(body.trip).toBeNull();
    expect(body.reasons.map((r: { code: string }) => r.code)).toContain('noPool');
    expect(body.facts.symbol).toBe('WQIE');
  });

  it('gives verdict 3 with the revert reason when selling fails', async () => {
    const { body } = await get('direct', { override: blockSell });
    expect(body.trip.buy.ok).toBe(true);
    expect(body.trip.sellable).toBe(false);
    expect(body.trip.sell).toMatchObject({ ok: false, taxBps: null, reason: 'TRANSFER_BLOCKED' });
    expect(body.verdict).toBe(3);
    expect(body.reasons[0]).toMatchObject({ code: 'sellFailed', params: { reason: 'TRANSFER_BLOCKED' } });
    expect(body.reasons[0].text).toContain('TRANSFER_BLOCKED');
  });

  it('feeds a failed sell to the preview rules (R12) from the cache only', async () => {
    const { service, app } = await get('direct', { override: blockSell });
    expect(service.sellChecks([TOKEN_CASES.direct.toUpperCase().replace('0X', '0x'), TOKEN_CASES.stable])).toEqual([
      { token: TOKEN_CASES.direct, sellable: false, reason: 'TRANSFER_BLOCKED' },
    ]);
    await app.close();
  });

  it('answers from the cache, and limits ?fresh=1 per IP', async () => {
    const { service, runs } = replayTokenService('direct');
    const app = buildApp({ config, tokens: service });
    const url = `/v1/token/${TOKEN_CASES.direct}`;
    expect((await app.inject({ method: 'GET', url })).json().cached).toBe(false);
    expect((await app.inject({ method: 'GET', url })).json().cached).toBe(true);
    expect(runs).toHaveLength(1);
    expect((await app.inject({ method: 'GET', url: `${url}?fresh=1` })).json().cached).toBe(false);
    const limited = await app.inject({ method: 'GET', url: `${url}?fresh=1` });
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(runs).toHaveLength(2);
  });

  it('expires cached reports after cacheMinutes', async () => {
    let now = 1_000_000;
    const { service, runs } = replayTokenService('stable', { now: () => now });
    await service.check(TOKEN_CASES.stable);
    now += config.limits.tokenCheck.cacheMinutes * 60_000 - 1;
    expect((await service.check(TOKEN_CASES.stable)).cached).toBe(true);
    now += 1;
    expect((await service.check(TOKEN_CASES.stable)).cached).toBe(false);
    expect(runs).toHaveLength(2);
  });

  it('rejects an address that is not 20 bytes of hex', async () => {
    const { service } = replayTokenService('direct');
    const res = await buildApp({ config, tokens: service }).inject({ method: 'GET', url: '/v1/token/0x1234?lang=ms' });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/alamat/);
  });
});

describe('GET /v1/tokens (recorded chain head)', () => {
  it('lists tokens paired with WQIE or a stable, with reports once checked', async () => {
    const { service } = replayTokenService('board');
    const app = buildApp({ config, tokens: service });
    const first = (await app.inject({ method: 'GET', url: '/v1/tokens' })).json();
    const bases = [config.mainnet.tokens.wqie!, ...config.mainnet.stables.map((k) => config.mainnet.tokens[k]!)].map((t) => t.address.toLowerCase());
    expect(first.tokens.length).toBeGreaterThan(0);
    for (const t of first.tokens) {
      expect(bases).not.toContain(t.token);
      expect(t.pairs.length).toBeGreaterThan(0);
      expect(t.report).toBeNull();
      expect(t.fixture).toBe(false);
    }
    expect(first.tokens.map((t: { token: string }) => t.token)).toContain(TOKEN_CASES.direct);
  });

  it('serves a partial read, and keeps every token it had when a later read is partial too', async () => {
    let fail = true;
    const { service } = replayTokenService('board', {
      override: (key) => (fail && key.includes('"data":"0x0dfe1681"') ? { error: { message: 'eth_call: HTTP 429' } } : undefined),
    });
    const partial = await service.list();
    fail = false;
    expect((await service.refreshBoard()).complete).toBe(true);
    const full = await service.list();
    expect(full.tokens.length).toBeGreaterThan(partial.tokens.length);
    fail = true;
    expect((await service.refreshBoard()).complete).toBe(false);
    expect((await service.list()).tokens.map((t) => t.token)).toEqual(full.tokens.map((t) => t.token));
  });
});
