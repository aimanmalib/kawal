// scripts/lib/business.ts: demand counted on the token board, example size and free limits for docs/MEASURED.md.
import { describe, expect, it } from 'vitest';
import { boardDemand, businessLines, codeLines, CREDENTIAL, type BoardToken, type FreeLimits } from '../../../scripts/lib/business.ts';

const tok = (token: string, codes: string[], verdict: number, block: number, fixture = false): BoardToken => ({
  token,
  fixture,
  report: { verdict, block, reasons: codes.map((code) => ({ code })) },
});

const limits: FreeLimits = {
  rateLimit: { simulatePerMinutePerIp: 30, windowMs: 60000 },
  tokenCheck: { freshPerMinutePerIp: 1, cacheMinutes: 30, verdict: { topHolderBps: 5000 } },
  swap: { quotePerMinutePerIp: 10 },
  approvals: { perMinutePerIp: 20 },
  txLookup: { perMinutePerIp: 20 },
  lend: { perMinutePerIp: 20 },
  watch: { subscriptionsPerIpPerDay: 10 },
};

describe('board demand', () => {
  const board = [
    tok('0xa', ['emptyPool', 'unverified'], 2, 105),
    tok('0xb', ['noPool'], 1, 101),
    tok('0xc', ['topHolder', 'unverified'], 2, 103),
    tok('0xd', [], 1, 102),
    tok('0xe', ['buyFailed'], 3, 104),
    tok('0xf', ['buyFailed'], 3, 999, true),
  ];

  it('counts tokens, not reasons, and leaves the test tokens out', () => {
    expect(boardDemand(board)).toEqual({
      tokens: 5,
      emptyPool: 1,
      noPool: 1,
      buyFailed: 1,
      notBuyable: 3,
      topHolder: 1,
      unverified: 2,
      flagged: 3,
      fromBlock: 101,
      toBlock: 105,
    });
  });

  it('does not count a token with no pool as flagged: no pool alone is verdict 1', () => {
    expect(boardDemand([tok('0xb', ['noPool'], 1, 1)]).flagged).toBe(0);
  });

  it('copes with a board that has no reports yet', () => {
    const d = boardDemand([{ token: '0xa', fixture: false, report: null }]);
    expect(d).toMatchObject({ tokens: 1, notBuyable: 0, fromBlock: null, toBlock: null });
  });
});

describe('integration size and credentials', () => {
  it('counts code lines only', () => {
    expect(codeLines('// head\nimport x from "y";\n\n/* a\n * b\n */\nconst a = 1; // tail\n')).toBe(2);
  });

  it('finds key and secret words, not ordinary ones', () => {
    expect(CREDENTIAL.test("headers: { 'x-api-key': k }")).toBe(true);
    expect(CREDENTIAL.test('Authorization: Bearer x')).toBe(true);
    expect(CREDENTIAL.test('const token = process.argv[2]; checkToken(token)')).toBe(false);
  });
});

describe('MEASURED lines', () => {
  const lines = businessLines({
    at: '2026-11-26 21:13',
    site: 'https://example.org',
    builtAt: '2026-11-26 19:24',
    demand: boardDemand([tok('0xa', ['emptyPool'], 2, 7), tok('0xb', ['noPool'], 1, 9)]),
    examples: [{ file: 'examples/a.ts', lines: 8 }],
    credentialFiles: [],
    limits,
  });
  const text = lines.join('\n');

  it('writes the dated demand, the example size and the limits from config', () => {
    expect(lines[0]).toBe('## Business: demand, integration cost and free limits');
    expect(text).toContain('could not get on 2026-11-26: 2 of 2 (pool holds almost none of the token, so a buy is quoted at 0: 1; no QIEDEX pool with WQIE or QUSDC holds enough for a trial buy: 1; buy reverted: 0)');
    expect(text).toContain('more than 50.00% of the supply');
    expect(text).toContain('`examples/a.ts` 8');
    expect(text).toContain('a client secret: 0');
    expect(text).toContain('30 previews a minute; 1 fresh token check a minute');
    expect(text).toContain('reports at blocks 7 to 9');
  });

  it('names no price', () => {
    expect(text).not.toMatch(/\$ ?\d|\bUSD ?\d|\bRM ?\d|per month|\/month|a month\b/i);
  });
});
