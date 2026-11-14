// POST /v1/simulate replayed from a recorded QIE mainnet fork (test/fixtures/simulate-live.json).
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { cases, type CaseName } from './simulate-cases.js';
import { config, fixture, replayService } from './simulate-replay.js';

const all = cases(config.mainnet);
const qusdc = config.mainnet.tokens.qusdc!.address.toLowerCase();
const router = config.mainnet.qiedex.router.toLowerCase();

type Override = (key: string) => { result?: unknown } | undefined;

async function preview(name: CaseName, override?: Override) {
  const { service } = replayService(name, { override });
  const app = buildApp({ config, service });
  const res = await app.inject({ method: 'POST', url: '/v1/simulate', payload: all[name] });
  return { res, body: res.json() };
}

describe('POST /v1/simulate (recorded fork)', () => {
  it('previews a swap: block, QIE out, QUSDC in, decoded calls and events, USD', async () => {
    const { res, body } = await preview('swap');
    expect(res.statusCode).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(body).toMatchObject({ mode: 'fork', chainId: 1990, block: fixture.block, success: true, assumeFunded: true, cached: false });
    const token = body.tokens.find((t: { token: string }) => t.token === qusdc);
    expect(token).toMatchObject({ symbol: 'QUSDC', decimals: 6, difference: '0' });
    expect(BigInt(token.delta)).toBeGreaterThan(0n);
    expect(token.delta).toBe(token.logDelta);
    const sender = body.native.find((n: { address: string }) => n.address === all.swap.from.toLowerCase());
    expect(BigInt(sender.delta)).toBe(-(10n ** 18n) - BigInt(sender.gasCost));
    expect(BigInt(sender.gasCost)).toBe(BigInt(body.gasUsed) * BigInt(body.gasPrice));
    expect(body.calls[0]).toMatchObject({ depth: 0, to: router, function: 'swapExactETHForTokens' });
    expect(body.calls.map((c: { function: string }) => c.function)).toEqual(expect.arrayContaining(['deposit', 'transfer', 'swap']));
    expect(body.events.map((e: { name: string }) => e.name)).toEqual(expect.arrayContaining(['Deposit', 'Transfer', 'Sync', 'Swap']));
    expect(body.usd.qie).toMatchObject({ feed: config.mainnet.oracle.feeds.QIE });
    expect(body.usd.qie.price).toBeGreaterThan(0);
    expect(body.usd.tokens[qusdc]).toEqual({ price: 1, source: 'stable' });
    expect(body.names[router]).toBe('QIEDEX router');
    expect(body.contracts[router]).toEqual({ verified: false, name: null });
    expect(body.contracts[qusdc].verified).toBe(true);
    // Facts of the recorded block: the pool price sits below the oracle value and the router source is unverified.
    expect(body.warnings.map((w: { id: string }) => w.id)).toEqual(['R08', 'R11']);
    expect(body.warnings[1]).toMatchObject({ level: 'info', subject: router, title: 'QIE sent to an unverified contract' });
    expect(body.warnings[1].detail).toContain('QIEDEX router');
  });

  it('translates warnings for the caller language', async () => {
    const { service } = replayService('approveUnlimited');
    const app = buildApp({ config, service });
    const res = await app.inject({ method: 'POST', url: '/v1/simulate', payload: all.approveUnlimited, headers: { 'accept-language': 'ms' } });
    const r01 = res.json().warnings.find((w: { id: string }) => w.id === 'R01');
    expect(r01).toMatchObject({ level: 'danger', levelLabel: 'Bahaya', title: 'Kelulusan tanpa had' });
  });

  it('reports a transfer tax: balance change smaller than the Transfer logs say', async () => {
    const balanceAfter = Object.keys(fixture.cases.swap).find((k) => k.includes(qusdc) && k.includes('0x70a08231') && k.endsWith('"latest"]'))!;
    const recorded = BigInt(fixture.cases.swap[balanceAfter]!.result as string);
    const taxed = `0x${(recorded - 1000n).toString(16).padStart(64, '0')}`;
    const { body } = await preview('swap', (k) => (k === balanceAfter ? { result: taxed } : undefined));
    const token = body.tokens.find((t: { token: string }) => t.token === qusdc);
    expect(token.difference).toBe('-1000');
  });

  it('runs a reverting transaction and decodes the reason', async () => {
    const { body } = await preview('swapReverts');
    expect(body).toMatchObject({ success: false, block: fixture.block });
    expect(body.revertReason).toContain('INSUFFICIENT_OUTPUT_AMOUNT');
    expect(body.warnings.map((w: { id: string }) => w.id)).toEqual(['R10']);
    expect(BigInt(body.gasUsed)).toBeGreaterThan(0n);
    expect(body.tokens).toEqual([]);
  });

  it('lists an unlimited approval with spender facts', async () => {
    const { body } = await preview('approveUnlimited');
    expect(body.success).toBe(true);
    expect(body.approvals).toEqual([
      expect.objectContaining({ token: qusdc, kind: 'erc20', spender: router, unlimited: true, approved: true, spenderHasCode: true, spenderVerified: false }),
    ]);
    // Unlimited (R01) to an unverified contract (R04) escalates R01 to danger.
    expect(body.warnings.map((w: { id: string; level: string }) => `${w.id}:${w.level}`)).toEqual(['R01:danger', 'R04:caution']);
  });

  it('does not fund the sender: insufficient funds is the answer', async () => {
    const { body } = await preview('unfunded');
    expect(body).toMatchObject({ success: false, assumeFunded: false, gasUsed: '0', block: fixture.block });
    expect(body.revertReason).toMatch(/insufficient funds/i);
    expect(body.warnings).toEqual([expect.objectContaining({ id: 'R10', level: 'danger' })]);
  });
});
