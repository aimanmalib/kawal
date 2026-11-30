// /docs from the OpenAPI fixtures the API test keeps equal to the server's document: the footer link, the
// SDK tarball named after the package version, every documented route listed under its group, the MCP tools
// and a client config naming both servers, contract
// addresses (deployed or marked not yet), limits from the document, Malay text, code blocks that scroll
// inside themselves, and no side scroll at 320 px.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_TIMEOUT_MS } from '../packages/sdk/src/client';
import { mockApi } from './mock-api';

const root = join(import.meta.dirname, '..');
const read = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const sdk = read('packages/sdk/package.json') as { name: string; version: string };
const text = { en: read('config/i18n/en.json').web, ms: read('config/i18n/ms.json').web };
const spec = (lang: string) =>
  read(`e2e/fixtures/openapi-${lang}.json`) as { paths: Record<string, Record<string, { tags: string[] }>>; 'x-kawal': { mcp: { tools: string[]; companion: { url: string } } } };
const shots = process.env.AUTOPILOT_BUKTI_DIR;
const judge = read('config/judge.json') as { docsBase: string; trust: Record<string, string[]> };
const attester = (read('config/mainnet.json') as { attesters: { kawal: string } }).attesters.kawal;

async function noSideScroll(page: Page, where: string) {
  const s = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(s.scroll, where).toBeLessThanOrEqual(s.client);
}

test('docs lists the SDK, every API route, contract addresses, limits and limitations', async ({ page }, info) => {
  const asked: string[] = [];
  await mockApi(page);
  await page.route('**/openapi.json*', (r) => {
    const lang = new URL(r.request().url()).searchParams.get('lang') ?? 'en';
    asked.push(lang);
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify(spec(lang)) });
  });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.locator('.ftr').getByRole('link', { name: text.en.nav.docs }).click();
  await expect(page).toHaveURL(/\/docs$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text.en.docs.title);

  await expect(page.getByTestId('docs-install')).toHaveText(`npm install ${sdk.name} viem`);
  await expect(page.getByTestId('docs-install-site')).toContainText(`/sdk/${sdk.name}-${sdk.version}.tgz`);
  const documented = Object.entries(spec('en').paths).flatMap(([path, item]) => Object.values(item).map((op) => ({ path, tag: op.tags[0] })));
  for (const { path, tag } of documented) await expect(page.getByTestId(`docs-ops-${tag}`).getByText(path, { exact: true }).first()).toBeVisible();

  const mcp = spec('en')['x-kawal'].mcp;
  await expect(page.getByTestId('docs-mcp-tools').locator('li')).toHaveText(mcp.tools);
  const config = JSON.parse((await page.getByTestId('docs-mcp-config').textContent()) ?? '{}') as { mcpServers: Record<string, { url: string }> };
  expect(Object.values(config.mcpServers).map((s) => s.url)).toEqual([new URL('/mcp', page.url()).href, mcp.companion.url]);

  const kawal = page.getByTestId('docs-kawal').locator('dd');
  await expect(kawal).toHaveCount(4);
  for (let i = 0; i < 4; i++) {
    const dd = kawal.nth(i);
    const deployed = await dd.locator('a').count();
    if (deployed) await expect(dd.locator('a')).toHaveAttribute('href', /\/address\/0x[0-9a-fA-F]{40}$/);
    else await expect(dd).toHaveText(text.en.docs.notDeployed);
  }
  await expect(page.getByTestId('docs-limits').locator('li')).toHaveCount(5);

  // Code blocks scroll on their own; the page does not, also after jumping to a section from the table of contents.
  await page.locator('.docs-toc a[href="#limitations"]').click();
  await expect(page).toHaveURL(/#limitations$/);
  await noSideScroll(page, 'docs at 320 px');
  if (shots) await page.screenshot({ path: join(shots, `kawal-p3e-${info.project.name}-docs.png`), fullPage: true });

  await page.getByRole('button', { name: 'MS' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text.ms.docs.title);
  await expect(page.getByTestId('docs-ops-preview')).toContainText('/v1/simulate');
  expect(asked).toContain('ms');
  await noSideScroll(page, 'docs in Malay');
  if (shots) await page.screenshot({ path: join(shots, `kawal-p3e-${info.project.name}-docs-ms.png`), fullPage: false });
});

test('docs keeps the SDK, addresses and limitations when the API description cannot be read', async ({ page }) => {
  await mockApi(page);
  await page.route('**/openapi.json*', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"upstream_unavailable","message":"x"}' }));
  await page.goto('/docs');
  await expect(page.getByText(text.en.docs.error).first()).toBeVisible();
  await expect(page.getByTestId('docs-install')).toBeVisible();
  await expect(page.getByTestId('docs-kawal').locator('dd')).toHaveCount(4);
});

test('docs says what the contracts enforce, what depends on the server and what Kawal keeps', async ({ page }) => {
  await mockApi(page);
  await page.route('**/openapi.json*', (r) => {
    const lang = new URL(r.request().url()).searchParams.get('lang') ?? 'en';
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify(spec(lang)) });
  });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/docs');
  await page.locator('.docs-toc a[href="#trust"]').click();
  await expect(page).toHaveURL(/#trust$/);
  const items = (lang: 'en' | 'ms', group: string) =>
    judge.trust[group]!.map((k) => (text[lang].docs.trustItem[group][k] as string).replace('{seconds}', String(DEFAULT_TIMEOUT_MS / 1000)));
  for (const lang of ['en', 'ms'] as const) {
    if (lang === 'ms') await page.getByRole('button', { name: 'MS' }).click();
    await expect(page.getByRole('heading', { level: 2, name: text[lang].docs.trust })).toBeVisible();
    for (const group of Object.keys(judge.trust)) await expect(page.getByTestId(`docs-trust-${group}`).locator('li')).toHaveText(items(lang, group));
    await expect(page.getByTestId('docs-trust-server')).not.toContainText('{');
    await noSideScroll(page, `docs trust section (${lang}) at 320 px`);
  }
  await expect(page.getByTestId('docs-attester').locator('a')).toHaveAttribute('href', new RegExp(`/address/${attester}$`, 'i'));
  await expect(page.getByTestId('docs-security').locator('a')).toHaveAttribute('href', new URL('SECURITY.md', judge.docsBase).href);
});
