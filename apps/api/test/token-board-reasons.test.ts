// The board says WHY (decision 0049): every stored report's reasons, worded in the caller's language,
// rows sorted by verdict and then by the most severe reason in `tokenCheck.reasonOrder`, and `reasonCounts`
// counted from the same stored reports over the tokens other people listed. No check is run for any of it.
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { BoardStore, type StoredReport } from '../src/token/board-store.js';
import type { Reason, Verdict } from '../src/token/report.js';
import { orderBoard, type BoardEntry } from '../src/token/service.js';
import { config, replayTokenService } from './token-replay.js';

const order = config.limits.tokenCheck.reasonOrder;
const addr = (n: number) => '0x' + n.toString(16).padStart(40, '0');

function stored(token: string, verdict: Verdict, reasons: Reason[]): StoredReport {
  return {
    token,
    chainId: 1990,
    block: 100,
    route: null,
    trip: null,
    facts: { name: null, symbol: 'T' + token.slice(-2) } as unknown as StoredReport['facts'],
    maxTaxBps: null,
    verdict,
    reasons,
    reportHash: '0x00',
    checkedAt: 1_000,
  };
}

function seeded() {
  const store = new BoardStore(':memory:');
  const trap = config.mainnet.kawal.fixtures.trap!.toLowerCase();
  const rows: [string, Verdict, Reason[]][] = [
    [addr(1), 1, [{ code: 'noPool', params: {} }]],
    [addr(2), 2, [{ code: 'unverified', params: {} }, { code: 'emptyPool', params: {} }]],
    [addr(3), 2, [{ code: 'unverified', params: {} }, { code: 'ownerPowers', params: { functions: 'mint' } }]],
    [trap, 3, [{ code: 'buyFailed', params: { reason: 'reverted' } }]],
    [addr(5), 3, [{ code: 'sellFailed', params: { reason: 'TRANSFER_FAILED' } }, { code: 'unverified', params: {} }]],
  ];
  store.saveBoard({ at: Date.now(), complete: true, tokens: [...rows.map(([token]) => ({ token, pairs: ['0x01'] })), { token: addr(6), pairs: ['0x02'] }] });
  for (const [token, v, reasons] of rows) store.saveReport(stored(token, v, reasons));
  return { store, trap };
}

describe('token board reasons', () => {
  it('carries each token’s stored reasons, worded, and counts them for tokens other people listed', async () => {
    const { store, trap } = seeded();
    const { service } = replayTokenService('board', { store });
    const app = buildApp({ config, tokens: service });
    const body = (await app.inject({ method: 'GET', url: '/v1/tokens?lang=en' })).json();
    expect(body.tokens.map((t: { token: string }) => t.token)).toEqual([addr(5), addr(3), addr(2), addr(1), addr(6), trap]);
    const first = body.tokens[0].report;
    expect(first.reasons.map((r: Reason) => r.code)).toEqual(['sellFailed', 'unverified']);
    expect(first.reasons[0].text).toContain('TRANSFER_FAILED');
    for (const t of body.tokens) if (t.report?.verdict >= 2) expect(t.report.reasons[0].code).toEqual(expect.any(String));
    // The test token's buyFailed is not counted; keys come most severe first.
    expect(body.reasonCounts).toEqual({ sellFailed: 1, ownerPowers: 1, emptyPool: 1, unverified: 3, noPool: 1 });
    expect(Object.keys(body.reasonCounts)).toEqual(['sellFailed', 'ownerPowers', 'emptyPool', 'unverified', 'noPool']);
    const ms = (await app.inject({ method: 'GET', url: '/v1/tokens?lang=ms' })).json();
    expect(ms.tokens[1].report.reasons[0].text).not.toBe(body.tokens[1].report.reasons[0].text);
    store.close();
  });

  it('orders by the configured reason order, not by a list in the code', () => {
    const row = (token: string, reasons: Reason[]): BoardEntry => ({
      token,
      pairs: [],
      fixture: false,
      report: { verdict: 2, maxTaxBps: null, block: 1, checkedAt: 1, reportHash: '0x00', reasons, symbol: null, name: null, sellable: null },
    });
    const a = row('a', [{ code: 'unverified', params: {} }]);
    const b = row('b', [{ code: 'emptyPool', params: {} }]);
    expect(orderBoard([a, b], ['emptyPool', 'unverified']).tokens.map((t) => t.token)).toEqual(['b', 'a']);
    expect(orderBoard([a, b], ['unverified', 'emptyPool']).tokens.map((t) => t.token)).toEqual(['a', 'b']);
    expect(order.length).toBeGreaterThan(0);
  });
});
