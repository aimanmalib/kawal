// GET /badge/token/<address>.svg: the verdict Kawal already holds for a token as an SVG for other sites. Checked here:
// the four looks, that a badge never starts a check (other sites fetch one on every page view), the grey badge for a
// report that is too old, the language from ?lang= only, cache headers and content type, and escaped text.
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { badgeSvg, textWidth } from '../src/badge/svg.js';
import { loadConfig } from '../src/config.js';
import { BoardStore, type StoredReport } from '../src/token/board-store.js';
import type { CheckOptions } from '../src/token/check.js';
import { TokenService } from '../src/token/service.js';

const config = loadConfig();
const TOKEN = '0x00000000000000000000000000000000000000b2';
const HOUR = 3_600_000;
const text = (lang: 'en' | 'ms', key: string) => key.split('.').reduce<unknown>((node, k) => (node as Record<string, unknown>)[k], config.i18n[lang]) as string;

function stored(verdict: 1 | 2 | 3, ageMs: number, token = TOKEN): StoredReport {
  return { token, chainId: 1990, block: 4_200_000, route: null, trip: null, facts: {}, maxTaxBps: null, verdict, reasons: [], reportHash: '0x00', checkedAt: Date.now() - ageMs } as unknown as StoredReport;
}

function setup(reports: StoredReport[] = []) {
  const store = new BoardStore(':memory:');
  for (const r of reports) store.saveReport(r);
  let runs = 0;
  const pool = {
    run: async () => {
      runs++;
      throw new Error('a badge must not start a check');
    },
  };
  const check = { tokenCheck: config.limits.tokenCheck, mainnet: config.mainnet } as unknown as CheckOptions;
  const tokens = new TokenService({ pool, check, upstreamUrl: 'http://127.0.0.1:1', store });
  const app = buildApp({ config, tokens, version: 'test' });
  const get = (url: string, headers: Record<string, string> = {}) => app.inject({ method: 'GET', url, headers });
  return { get, runs: () => runs };
}

describe('GET /badge/token/:address.svg', () => {
  it('shows "not checked yet" in grey for a token Kawal holds no report of, without starting a check', async () => {
    const { get, runs } = setup();
    const res = await get(`/badge/token/${TOKEN}.svg`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/svg+xml; charset=utf-8');
    expect(res.headers['cache-control']).toBe(`public, max-age=${config.limits.badge.cacheSeconds}`);
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBe("default-src 'none'");
    expect(res.body).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" /);
    expect(res.body).toContain(`>${text('en', 'api.badge.none')}</text>`);
    expect(res.body).toContain('fill="#a9b2ae"');
    expect(runs()).toBe(0);
  });

  it('shows the stored verdict in its colour, with the block it was measured at in the tooltip', async () => {
    const { get, runs } = setup([stored(1, HOUR), stored(2, HOUR, '0x00000000000000000000000000000000000000c3'), stored(3, HOUR, '0x00000000000000000000000000000000000000d4')]);
    const cases = [
      [TOKEN, 1, '#7fdca4'],
      ['0x00000000000000000000000000000000000000c3', 2, '#f5c453'],
      ['0x00000000000000000000000000000000000000D4', 3, '#ff7d6e'],
    ] as const;
    for (const [token, verdict, fill] of cases) {
      const body = (await get(`/badge/token/${token}.svg`)).body;
      expect(body).toContain(`>${text('en', `api.badge.verdict.${verdict}`)}</text>`);
      expect(body).toContain(`fill="${fill}"`);
      expect(body).toMatch(/<title>Kawal: .*block 4200000 on \d{4}-\d{2}-\d{2} \(UTC\)\.<\/title>/);
    }
    expect(runs()).toBe(0);
  });

  it('turns grey once the stored report is older than badge.maxReportAgeHours', async () => {
    const { get } = setup([stored(1, (config.limits.badge.maxReportAgeHours + 1) * HOUR)]);
    const body = (await get(`/badge/token/${TOKEN}.svg`)).body;
    expect(body).toContain(`>${text('en', 'api.badge.stale')}</text>`);
    expect(body).toContain('fill="#a9b2ae"');
    expect(body).not.toContain(text('en', 'api.badge.verdict.1'));
  });

  it('takes its language from ?lang= only, so a cached badge is the same for every viewer', async () => {
    const { get } = setup([stored(2, HOUR)]);
    expect((await get(`/badge/token/${TOKEN}.svg?lang=ms`)).body).toContain(`>${text('ms', 'api.badge.verdict.2')}</text>`);
    expect((await get(`/badge/token/${TOKEN}.svg`, { 'accept-language': 'ms' })).body).toContain(`>${text('en', 'api.badge.verdict.2')}</text>`);
  });

  it('refuses a path that is not a token address', async () => {
    const { get } = setup();
    const res = await get('/badge/token/0x1234.svg');
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'invalid_request' });
  });
});

describe('badgeSvg', () => {
  it('escapes every text and sizes each box to its text', () => {
    const svg = badgeSvg({ label: 'Kawal', value: '<b>"x" & \'y\'</b>', title: '<script>alert(1)</script>', tone: 'danger' });
    expect(svg).not.toMatch(/<b>|<script>|"x"/);
    expect(svg).toContain('&#60;b&#62;&#34;x&#34; &#38; &#39;y&#39;&#60;/b&#62;');
    expect(svg).toContain('<title>&#60;script&#62;alert(1)&#60;/script&#62;</title>');
    expect(svg.match(/<text /g)).toHaveLength(2);
    const width = Number(/^<svg [^>]*width="(\d+)"/.exec(svg)![1]);
    expect(width).toBe(textWidth('Kawal') + textWidth('<b>"x" & \'y\'</b>') + 24);
  });

  it('measures longer text as wider, capitals and wide letters more than narrow ones', () => {
    expect(textWidth('Kawal')).toBeGreaterThan(25);
    expect(textWidth('Check before buying')).toBeGreaterThan(textWidth('No problems found'));
    expect(textWidth('WWW')).toBeGreaterThan(textWidth('iii'));
  });
});
