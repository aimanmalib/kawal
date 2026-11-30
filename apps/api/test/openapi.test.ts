// GET /openapi.json: an OpenAPI 3.1 document whose operations match the routes the server registers (both
// ways), body schemas taken from the validators, limits from limits.json, text in English and Malay. The
// e2e fixtures for /docs are this document; the last test keeps them equal to it
// (UPDATE_OPENAPI_FIXTURES=1 rewrites them).
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { buildOpenApi } from '../src/http/openapi.js';
import { createI18n } from '../src/i18n.js';

const config = loadConfig();
const app = buildApp({ config, version: 'test' });
const src = fileURLToPath(new URL('../src', import.meta.url));
const fixtures = fileURLToPath(new URL('../../../e2e/fixtures', import.meta.url));

type Op = { operationId: string; summary: string; description: string; tags: string[]; parameters: { name: string; in: string }[]; requestBody?: { content: Record<string, { schema: { required?: string[]; properties: Record<string, unknown> } }> }; 'x-rate-limit'?: Record<string, number>; responses: Record<string, unknown> };
type Doc = { openapi: string; info: { version: string }; tags: { name: string }[]; paths: Record<string, Record<string, Op>>; 'x-kawal': { chainId: number; limits: Record<string, unknown> } };

async function get(lang: string): Promise<{ doc: Doc; headers: Record<string, unknown> }> {
  const res = await app.inject({ method: 'GET', url: `/openapi.json?lang=${lang}` });
  expect(res.statusCode).toBe(200);
  return { doc: res.json() as Doc, headers: res.headers };
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : n.endsWith('.ts') ? [join(dir, n)] : []));
}

/** `METHOD /path/:param` for every get/post/delete route written in the server source. */
function sourceRoutes(): string[] {
  const out = new Set<string>();
  for (const f of walk(src)) {
    for (const m of readFileSync(f, 'utf8').matchAll(/app\.(get|post|delete)\('(\/(?:v1\/|openapi|mcp|badge\/)[^']*)'/g)) out.add(`${m[1]!.toUpperCase()} ${m[2]}`);
  }
  return [...out];
}

const ops = (doc: Doc) => Object.entries(doc.paths).flatMap(([path, item]) => Object.entries(item).map(([method, op]) => ({ method: method.toUpperCase(), path, op })));
const asRegex = (route: string) => new RegExp('^' + route.replace(/[.]/g, '\\.').replace(/:\w+/g, '[^/]+') + '$');

describe('GET /openapi.json', () => {
  it('is OpenAPI 3.1 with unique operation ids, open to other origins and never cached long', async () => {
    const { doc, headers } = await get('en');
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.info.version).toBe('test');
    expect(doc['x-kawal'].chainId).toBe(config.mainnet.chainId);
    const ids = ops(doc).map((o) => o.op.operationId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(headers['access-control-allow-origin']).toBe('*');
    expect(headers['cache-control']).toBe('no-cache');
    const v1 = await app.inject({ method: 'GET', url: '/v1/openapi.json' });
    expect(v1.json()).toEqual(doc);
  });

  it('describes every route the server registers, and only those', async () => {
    const { doc } = await get('en');
    const routes = sourceRoutes();
    expect(routes.length).toBeGreaterThan(10);
    const documented = ops(doc).map((o) => `${o.method} ${o.path.replace(/\{(\w+)\}/g, 'x')}`);
    // The same document is also served under /v1 so clients that prefix every call still find it.
    for (const r of routes.filter((x) => x !== 'GET /v1/openapi.json')) {
      const [method, path] = r.split(' ') as [string, string];
      expect(documented.some((d) => d.startsWith(method + ' ') && asRegex(path).test(d.slice(method.length + 1))), r).toBe(true);
    }
    for (const d of documented) {
      const [method, path] = d.split(' ') as [string, string];
      expect(routes.some((r) => r.startsWith(method + ' ') && asRegex(r.slice(method.length + 1)).test(path)), d).toBe(true);
    }
  });

  it('declares path parameters, the lang parameter, a 2xx answer and translated text on each operation', async () => {
    const en = (await get('en')).doc;
    const ms = (await get('ms')).doc;
    const tags = new Set(en.tags.map((t) => t.name));
    for (const { path, method, op } of ops(en)) {
      for (const name of [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1])) expect(op.parameters.some((p) => p.name === name && p.in === 'path'), `${method} ${path} ${name}`).toBe(true);
      expect(op.parameters.some((p) => p.name === 'lang')).toBe(true);
      expect(Object.keys(op.responses).some((c) => c.startsWith('2'))).toBe(true);
      expect(op.tags.every((t) => tags.has(t))).toBe(true);
      expect(op.summary).not.toMatch(/^api\./);
      expect(op.description).not.toMatch(/api\.openapi/);
      const other = ms.paths[path]![method.toLowerCase()]!;
      expect(other.summary, `${method} ${path}`).not.toBe(op.summary);
    }
  });

  it('takes body schemas from the validators and rate limits from limits.json', async () => {
    const { doc } = await get('en');
    const sim = doc.paths['/v1/simulate']!.post!;
    const body = sim.requestBody!.content['application/json']!.schema;
    expect(body.required).toContain('from');
    expect(Object.keys(body.properties)).toEqual(expect.arrayContaining(['from', 'to', 'data', 'value']));
    expect(sim['x-rate-limit']).toEqual({ perMinute: config.limits.rateLimit.simulatePerMinutePerIp });
    expect(sim.description).toContain(String(config.limits.rateLimit.simulatePerMinutePerIp));
    const quote = doc.paths['/v1/swap/quote']!.post!.requestBody!.content['application/json']!.schema;
    expect(quote.required).toEqual(expect.arrayContaining(['from', 'tokenOut', 'amountIn']));
    expect(doc.paths['/v1/watch']!.post!['x-rate-limit']).toEqual({ perDay: config.limits.watch.subscriptionsPerIpPerDay });
    expect(doc['x-kawal'].limits.swapMaxAmountWei).toBe(config.limits.swap.maxAmountWei);
  });

  it('documents the badge as SVG with Markdown and HTML embed snippets that link the token page', async () => {
    const origin = config.share.origin;
    for (const lang of ['en', 'ms']) {
      const op = (await get(lang)).doc.paths['/badge/token/{address}.svg']!.get!;
      expect(Object.keys((op.responses['200'] as { content: Record<string, unknown> }).content)).toEqual(['image/svg+xml']);
      expect(op.description).toMatch(new RegExp(`\\[!\\[[^\\]]+\\]\\(${origin}/badge/token/\\{address\\}\\.svg\\)\\]\\(${origin}/token/\\{address\\}\\)`));
      expect(op.description).toContain(`<a href="${origin}/token/{address}"><img src="${origin}/badge/token/{address}.svg"`);
      expect(op.description).toContain(`${config.limits.badge.cacheSeconds} `);
      expect(op['x-rate-limit']).toBeUndefined();
    }
  });

  it('matches the e2e fixtures the /docs page is tested with', () => {
    const i18n = createI18n(config.i18n);
    for (const lang of i18n.locales) {
      const doc = buildOpenApi(config, i18n.translator(lang), 'test');
      const file = join(fixtures, `openapi-${lang}.json`);
      if (process.env.UPDATE_OPENAPI_FIXTURES === '1') writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
      expect(JSON.parse(readFileSync(file, 'utf8')), file).toEqual(doc);
    }
  });
});
