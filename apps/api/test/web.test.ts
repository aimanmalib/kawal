import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { clientIpResolver } from '../src/http/client-ip.js';
import { escapeHtml } from '../src/http/web.js';

const config = loadConfig();
const dir = mkdtempSync(join(tmpdir(), 'kawal-web-'));
const TOKEN = '0x' + 'ab'.repeat(20);
let app: FastifyInstance;

beforeAll(async () => {
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><title>Kawal</title></head><body><div id="root"></div></body></html>');
  writeFileSync(join(dir, 'assets', 'index-abc.js'), 'console.log(1)');
  writeFileSync(join(dir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  mkdirSync(join(dir, 'sdk'));
  writeFileSync(join(dir, 'sdk', 'kawal-sdk-9.9.9.tgz'), Buffer.from([0x1f, 0x8b]));
  app = buildApp({ config, web: { dir, commit: 'f'.repeat(40), tag: 'fffffff-202611150000' } });
  await app.ready();
});
afterAll(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('web app serving', () => {
  it.each(['/', '/tx', '/tokens', '/swap', '/approvals', '/approvals/alice.qie', '/watch', '/judge', '/pitch', `/token/${TOKEN}`, '/tx?x=1'])('serves the page at %s with 200, no-transform and CSP', async (url) => {
    const res = await app.inject(url);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.headers['cache-control']).toContain('no-transform');
    expect(res.headers['content-security-policy']).toBe(config.limits.web.contentSecurityPolicy);
    expect(res.body).toContain('<div id="root">');
  });

  it('answers unknown pages with the app shell and status 404', async () => {
    const res = await app.inject('/no-such-page');
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain('<div id="root">');
  });

  it('keeps unknown API paths as JSON 404', async () => {
    const res = await app.inject('/v1/nothing');
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('not_found');
  });

  it('caches hashed assets for long and other files briefly', async () => {
    const js = await app.inject('/assets/index-abc.js');
    expect(js.statusCode).toBe(200);
    expect(js.headers['content-type']).toMatch(/^text\/javascript/);
    expect(js.headers['cache-control']).toBe(`public, max-age=${config.limits.web.assetMaxAgeSeconds}, immutable`);
    const icon = await app.inject('/favicon.svg');
    expect(icon.headers['cache-control']).toBe(`public, max-age=${config.limits.web.fileMaxAgeSeconds}`);
  });

  it('serves the SDK tarball as gzip that the CDN never caches, so each download is counted', async () => {
    const res = await app.inject('/sdk/kawal-sdk-9.9.9.tgz');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/gzip');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.rawPayload.subarray(0, 2)).toEqual(Buffer.from([0x1f, 0x8b]));
  });

  it('puts the token address in the Open Graph title of a token page', async () => {
    const res = await app.inject(`/token/${TOKEN}`);
    expect(res.body).toContain(`content="${escapeHtml((config.i18n.en as unknown as { web: { og: { tokenTitle: string } } }).web.og.tokenTitle.replace('{address}', TOKEN))}"`);
    const other = await app.inject('/token/<script>');
    expect(other.body).not.toContain('<script>');
  });

  it('reports the running commit at /version.json without caching', async () => {
    const res = await app.inject('/version.json');
    expect(res.json()).toEqual({ commit: 'f'.repeat(40), tag: 'fffffff-202611150000' });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('refuses to start without a built index.html', () => {
    const empty = mkdtempSync(join(tmpdir(), 'kawal-web-empty-'));
    try {
      expect(() => buildApp({ config, web: { dir: empty, commit: 'x', tag: 'x' } })).toThrow(/index\.html/);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });

  it('escapes HTML special characters', () => {
    expect(escapeHtml(`<a href="x">'&`)).toBe('&#60;a href=&#34;x&#34;&#62;&#39;&#38;');
  });
});

describe('client address behind the CDN', () => {
  const resolve = clientIpResolver({ trustedRanges: ['104.16.0.0/13', '2606:4700::/32'], header: 'CF-Connecting-IP' });
  const req = (ip: string, header?: string) =>
    ({ ip, headers: header ? { 'cf-connecting-ip': header } : {} }) as unknown as Parameters<typeof resolve>[0];

  it('believes the CDN header only from a CDN peer', () => {
    expect(resolve(req('104.16.1.2', '203.0.113.9'))).toBe('203.0.113.9');
    expect(resolve(req('2606:4700::1', '2001:db8::5'))).toBe('2001:db8::5');
    expect(resolve(req('198.51.100.7', '203.0.113.9'))).toBe('198.51.100.7');
  });

  it('falls back to the peer when the header is missing or not an address', () => {
    expect(resolve(req('104.16.1.2'))).toBe('104.16.1.2');
    expect(resolve(req('104.16.1.2', 'not-an-ip'))).toBe('104.16.1.2');
  });

  it('rate limits on the resolved address in the app', async () => {
    const a = buildApp({ config, trustProxy: '127.0.0.1' });
    a.get('/test/ip', async (r) => ({ ip: r.clientIp }));
    await a.ready();
    const cdnPeer = config.limits.proxy.cloudflareRanges[0]!.split('/')[0]!;
    const res = await a.inject({ url: '/test/ip', remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': cdnPeer, 'cf-connecting-ip': '203.0.113.9' } });
    expect(res.json().ip).toBe('203.0.113.9');
    const spoof = await a.inject({ url: '/test/ip', remoteAddress: '198.51.100.7', headers: { 'cf-connecting-ip': '203.0.113.9' } });
    expect(spoof.json().ip).toBe('198.51.100.7');
    await a.close();
  });
});
