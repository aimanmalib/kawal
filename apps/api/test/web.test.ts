import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { clientIpResolver } from '../src/http/client-ip.js';
import { byteRange, escapeHtml, replaceFirst, versionedName } from '../src/http/web.js';

const config = loadConfig();
const dir = mkdtempSync(join(tmpdir(), 'kawal-web-'));
const TOKEN = '0x' + 'ab'.repeat(20);
let app: FastifyInstance;

beforeAll(async () => {
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><title>Kawal</title></head><body><div id="root"></div></body></html>');
  writeFileSync(join(dir, 'assets', 'index-abc.js'), 'console.log(1)');
  writeFileSync(join(dir, 'demo.mp4'), Buffer.from('0123456789'));
  writeFileSync(join(dir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  for (const [locale, path] of Object.entries(config.share.image.paths)) writeFileSync(join(dir, path), Buffer.from(`card-${locale}`));
  mkdirSync(join(dir, 'shots'));
  writeFileSync(join(dir, 'shots', 'poster.webp'), Buffer.from('RIFF0000WEBP'));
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
  it.each(['/', '/tx', '/tokens', '/swap', '/approvals', '/approvals/alice.qie', '/watch', '/judge', '/pitch', '/plans', `/token/${TOKEN}`, '/tx?x=1', `/tx/0x${'ab'.repeat(32)}`])('serves the page at %s with 200, no-transform and CSP', async (url) => {
    const res = await app.inject(url);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/html/);
    expect(res.headers['cache-control']).toContain('no-transform');
    expect(res.headers['content-security-policy']).toBe(config.limits.web.contentSecurityPolicy);
    expect(res.body).toContain('<div id="root">');
  });

  it('serves the demo video under a content-hashed name, whole and by byte range, as Safari asks for it', async () => {
    const video = versionedName('/demo.mp4', Buffer.from('0123456789'));
    expect(video).toMatch(/^\/demo-[0-9a-f]{12}\.mp4$/);
    expect(versionedName('/demo.mp4', Buffer.from('0123456780'))).not.toBe(video);
    const plain = await app.inject({ url: '/demo.mp4', headers: { range: 'bytes=0-1' } });
    expect([plain.statusCode, plain.headers.location, plain.headers['cache-control']]).toEqual([302, video, 'no-store']);
    const whole = await app.inject(video);
    expect(whole.statusCode).toBe(200);
    expect(whole.headers['content-type']).toBe('video/mp4');
    expect(whole.headers['accept-ranges']).toBe('bytes');
    expect(whole.headers['cache-control']).toBe(`public, max-age=${config.limits.web.assetMaxAgeSeconds}, immutable`);
    expect(whole.body).toBe('0123456789');
    const first = await app.inject({ url: video, headers: { range: 'bytes=0-1' } });
    expect(first.statusCode).toBe(206);
    expect(first.headers['content-range']).toBe('bytes 0-1/10');
    expect(first.body).toBe('01');
    const tail = await app.inject({ url: video, headers: { range: 'bytes=-3' } });
    expect([tail.statusCode, tail.body]).toEqual([206, '789']);
    const open = await app.inject({ url: video, headers: { range: 'bytes=4-' } });
    expect([open.statusCode, open.body, open.headers['content-range']]).toEqual([206, '456789', 'bytes 4-9/10']);
    const past = await app.inject({ url: video, headers: { range: 'bytes=20-30' } });
    expect([past.statusCode, past.headers['content-range']]).toEqual([416, 'bytes */10']);
  });

  it('reads one byte range and ignores headers it cannot use', () => {
    expect(byteRange(undefined, 10)).toBeNull();
    expect(byteRange('bytes=0-1,4-5', 10)).toBeNull();
    expect(byteRange('items=0-1', 10)).toBeNull();
    expect(byteRange('bytes=-', 10)).toBeNull();
    expect(byteRange('bytes=2-100', 10)).toEqual({ start: 2, end: 9 });
    expect(byteRange('bytes=-20', 10)).toEqual({ start: 0, end: 9 });
    expect(byteRange('bytes=5-2', 10)).toBe('unsatisfiable');
  });

  it('answers unknown pages with the app shell and status 404', async () => {
    const res = await app.inject('/no-such-page');
    expect(res.statusCode).toBe(404);
    expect((await app.inject('/tx/0x1234')).statusCode).toBe(404);
    expect(res.body).toContain('<div id="root">');
  });

  it('keeps unknown API paths as JSON 404', async () => {
    const res = await app.inject('/v1/nothing');
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('not_found');
  });

  it('serves the home page screenshots as WebP images', async () => {
    const res = await app.inject('/shots/poster.webp');
    expect([res.statusCode, res.headers['content-type']]).toEqual([200, 'image/webp']);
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

  const tag = (body: string, attr: 'property' | 'name', key: string) =>
    [...body.matchAll(new RegExp(`<meta ${attr}="${key}" content="([^"]*)" />`, 'g'))].map((m) => m[1]);
  const msg = (locale: string, key: string) => (config.i18n[locale] as unknown as { web: { og: Record<string, string> } }).web.og[key]!;
  const cardUrl = (locale: string) => `${config.share.origin}${versionedName(config.share.image.paths[locale]!, Buffer.from(`card-${locale}`))}`;

  it.each([
    { name: 'default', url: '/', headers: {}, locale: 'en', ogUrl: `${config.share.origin}/` },
    { name: '?lang=ms', url: '/swap?lang=ms', headers: {}, locale: 'ms', ogUrl: `${config.share.origin}/swap?lang=ms` },
    { name: 'Accept-Language ms', url: '/tx', headers: { 'accept-language': 'ms-MY,ms;q=0.9' }, locale: 'ms', ogUrl: `${config.share.origin}/tx?lang=ms` },
  ])('writes the link preview card for the page language ($name) with absolute https URLs', async ({ url, headers, locale, ogUrl }) => {
    const res = await app.inject({ url, headers });
    const body = res.body;
    expect(tag(body, 'property', 'og:url')).toEqual([ogUrl]);
    expect(tag(body, 'property', 'og:locale')).toEqual([config.share.ogLocale[locale]]);
    expect(tag(body, 'property', 'og:locale:alternate')).toEqual(Object.keys(config.share.ogLocale).filter((l) => l !== locale).map((l) => config.share.ogLocale[l]));
    expect(tag(body, 'property', 'og:image')).toEqual([cardUrl(locale)]);
    expect(tag(body, 'property', 'og:image')[0]).toMatch(/^https:\/\//);
    expect(tag(body, 'property', 'og:image:type')).toEqual(['image/png']);
    expect(tag(body, 'property', 'og:image:width')).toEqual([String(config.share.image.width)]);
    expect(tag(body, 'property', 'og:image:height')).toEqual([String(config.share.image.height)]);
    expect(tag(body, 'property', 'og:image:alt')).toEqual([escapeHtml(msg(locale, 'imageAlt'))]);
    expect(tag(body, 'property', 'og:description')).toEqual([escapeHtml(msg(locale, 'description'))]);
    expect(tag(body, 'name', 'twitter:card')).toEqual([config.share.twitterCard]);
    expect(body.indexOf('og:image')).toBeLessThan(body.indexOf('</head>'));
  });

  it('names each page in its title, description and language, and summarises it in #root for readers without JavaScript', async () => {
    type Web = { web: Record<string, Record<string, string>> };
    const m = (locale: string) => (config.i18n[locale] as unknown as Web).web;
    const named = (locale: string, page: string) => escapeHtml(m(locale).page!.title!.replace('{page}', page));
    const judge = (await app.inject('/judge')).body;
    expect(judge).toContain(`<title>${named('en', m('en').judge!.title!)}</title>`);
    expect(judge).toContain('<html lang="en">');
    expect(tag(judge, 'name', 'description')).toEqual([escapeHtml(m('en').judge!.lede!)]);
    expect(judge).toMatch(/<div id="root"><div class="prerender"><h1>[^<]+<\/h1>/);
    expect(judge).toContain(`<a href="${config.pages.links.at(-1)!.href}">`);
    for (const c of config.pages.contracts) {
      const address = (config.mainnet.kawal as unknown as Record<string, unknown>)[c.key];
      if (typeof address === 'string') expect(judge).toContain(`${config.mainnet.explorer.url}/address/${address}`);
    }
    const plans = (await app.inject('/plans?lang=ms')).body;
    expect(plans).toContain('<html lang="ms">');
    expect(plans).toContain(`<title>${named('ms', m('ms').plans!.title!)}</title>`);
    expect(plans).toContain(config.mainnet.tokens[config.pricing.token]!.symbol);
    expect(plans).not.toContain('{symbol}');
    expect((await app.inject(`/token/${TOKEN}`)).body).toContain(`<title>${escapeHtml(m('en').og!.tokenTitle!.replace('{address}', TOKEN))}</title>`);
    expect((await app.inject('/')).body).toContain(`<title>${escapeHtml(m('en').og!.title!)}</title>`);
    expect((await app.inject('/no-such-page')).body).toContain(`<title>${named('en', m('en').notFound!.title!)}</title>`);
  });

  it('serves each card image under a content-hashed name, cached for a year, with the plain name redirecting', async () => {
    for (const [locale, path] of Object.entries(config.share.image.paths)) {
      const hashed = cardUrl(locale).slice(config.share.origin.length);
      const plain = await app.inject(path);
      expect([plain.statusCode, plain.headers.location, plain.headers['cache-control']]).toEqual([302, hashed, 'no-store']);
      const res = await app.inject(hashed);
      expect([res.statusCode, res.headers['content-type'], res.body]).toEqual([200, 'image/png', `card-${locale}`]);
      expect(res.headers['cache-control']).toBe(`public, max-age=${config.limits.web.assetMaxAgeSeconds}, immutable`);
    }
  });

  it('refuses to start when a language has no card image', () => {
    const partial = mkdtempSync(join(tmpdir(), 'kawal-web-nocard-'));
    try {
      writeFileSync(join(partial, 'index.html'), '<html><head></head></html>');
      expect(() => buildApp({ config, web: { dir: partial, commit: 'x', tag: 'x' } })).toThrow(/link preview card/);
    } finally {
      rmSync(partial, { recursive: true, force: true });
    }
  });

  it('ships card images with the size and byte budget config/share.json sets', () => {
    const publicDir = join(dirname(fileURLToPath(import.meta.url)), '../../web/public');
    for (const path of Object.values(config.share.image.paths)) {
      const png = readFileSync(join(publicDir, path));
      expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([config.share.image.width, config.share.image.height]);
      expect(png.length).toBeLessThanOrEqual(config.share.image.maxKb * 1024);
    }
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

describe('page template rewriting', () => {
  it('replaces the first tag from its opening to its close, and leaves the text alone when either is missing', () => {
    expect(replaceFirst('<a><html x="1"><html>', '<html', '>', '<html lang="ms">')).toBe('<a><html lang="ms"><html>');
    expect(replaceFirst('<title>Old</title><title>Two</title>', '<title>', '</title>', '<title>New</title>')).toBe('<title>New</title><title>Two</title>');
    expect(replaceFirst('no tag here', '<title>', '</title>', 'x')).toBe('no tag here');
    expect(replaceFirst('<meta name="description" content="x"', '<meta name="description"', '>', '')).toBe('<meta name="description" content="x"');
  });

  // Regression for CodeQL js/polynomial-redos (decision 0081): the old /<meta name="description"[^>]*>/ grows with the
  // square of the unclosed openings. Measured on Node 22: 0.2 to 1 s for 3,000 (too fast to tell apart from a slow
  // runner), 2.6 to 10.7 s for 10,000, four times that for 20,000 (46 s on a loaded host); indexOf takes under 1 ms.
  // With 20,000 the old code fails the 500 ms bound (or the test timeout) on any machine.
  it('renders a page in linear time when the template has many unclosed meta openings', async () => {
    const slow = mkdtempSync(join(tmpdir(), 'kawal-web-slow-'));
    for (const [, path] of Object.entries(config.share.image.paths)) mkdirSync(dirname(join(slow, path)), { recursive: true });
    for (const [locale, path] of Object.entries(config.share.image.paths)) writeFileSync(join(slow, path), Buffer.from(`card-${locale}`));
    writeFileSync(
      join(slow, 'index.html'),
      '<!doctype html><html><head><title>Kawal</title></head><body><div id="root"></div></body></html>' + '<meta name="description"'.repeat(20_000),
    );
    const other = buildApp({ config, web: { dir: slow, commit: 'f'.repeat(40), tag: 'fffffff-202611150000' } });
    try {
      await other.ready();
      const started = performance.now();
      const res = await other.inject('/');
      expect(res.statusCode).toBe(200);
      expect(performance.now() - started).toBeLessThan(500);
    } finally {
      await other.close();
      rmSync(slow, { recursive: true, force: true });
    }
  });
});
