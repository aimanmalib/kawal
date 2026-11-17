// Writes the submission images to docs/hantar/img/ with Playwright's Chromium:
//   01-home.png … 07-swap-refused.png  seven 1280×800 screenshots of the live app (English)
//   logo.png                     the app mark at 512×512, from apps/web/public/favicon.svg
//   architecture.png             a copy of docs/architecture.png
// Usage: node scripts/render-gallery.ts [web origin]   (default https://kawal.sasateguh.com)
// Every /v1 request carries `x-kawal-internal: 1`, so these visits are not counted in /stats (K16).
// The two /swap shots connect a stand-in wallet that only reports the demo wallet's address and QIE's chain id;
// it refuses every other request, so the script asks for quotes and never signs or sends anything.
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from '@playwright/test';
import { prepareSwapContext, quote } from './lib/swap-capture.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const web = (process.argv[2] ?? 'https://kawal.sasateguh.com').replace(/\/$/, '');
const out = join(root, 'docs', 'hantar', 'img');
const net = JSON.parse(readFileSync(join(root, 'config', 'mainnet.json'), 'utf8')) as {
  chainId: number;
  tokens: Record<string, { address: string }>;
  kawal: { fixtures: Record<string, string> };
};
const gallery = JSON.parse(readFileSync(join(root, 'config', 'gallery.json'), 'utf8')) as {
  viewport: { width: number; height: number };
  logoSize: number;
  previewFrom: string;
  previewSpender: string;
  previewToken: string;
  swapToken: string;
  swapRefused: string;
  swapAmount: string;
};

const pad = (hex: string) => hex.toLowerCase().replace(/^0x/, '').padStart(64, '0');
const approveAll = (spender: string) => '0x095ea7b3' + pad(spender) + 'f'.repeat(64);

async function shot(page: Page, name: string) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: join(out, name) });
  process.stdout.write(`docs/hantar/img/${name}\n`);
}

async function swapShot(page: Page, token: string, listed: boolean, wait: string, name: string) {
  await quote(page, { web, token, listed, amount: gallery.swapAmount, wait });
  await page.locator('.result-slot').evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 80));
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.screenshot({ path: join(out, name) });
  process.stdout.write(`docs/hantar/img/${name}\n`);
}

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: gallery.viewport, locale: 'en-US', colorScheme: 'dark' });
  await ctx.route('**/v1/**', (route) => route.continue({ headers: { ...route.request().headers(), 'x-kawal-internal': '1' } }));
  const page = await ctx.newPage();

  await page.goto(`${web}/?lang=en`);
  await shot(page, '01-home.png');

  const token = net.tokens[gallery.previewToken]!.address;
  const q = new URLSearchParams({ from: gallery.previewFrom, to: token, data: approveAll(gallery.previewSpender), value: '0', lang: 'en' });
  await page.goto(`${web}/tx?${q}`);
  await page.getByRole('checkbox').first().check();
  await page.getByTestId('run').click();
  await page.locator('.result-slot .result').first().waitFor({ timeout: 60_000 });
  await page.locator('.result-slot').evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 80));
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.screenshot({ path: join(out, '02-preview.png') });
  process.stdout.write('docs/hantar/img/02-preview.png\n');

  await page.goto(`${web}/tokens?lang=en`);
  await page.getByTestId('board').waitFor({ timeout: 60_000 });
  const first = await page.locator('[data-testid="board"] a[href*="/token/"]').first().getAttribute('href');
  await shot(page, '03-tokens.png');

  await page.goto(new URL(first ?? '/tokens', web).toString());
  await page.getByTestId('token-report').waitFor({ timeout: 60_000 });
  await shot(page, '04-token.png');

  await page.goto(`${web}/judge?lang=en`);
  await shot(page, '05-judge.png');

  const swapCtx = await browser.newContext({ viewport: gallery.viewport, locale: 'en-US', colorScheme: 'dark' });
  await prepareSwapContext(swapCtx, gallery.previewFrom, net.chainId);
  const swap = await swapCtx.newPage();
  await swapShot(swap, net.tokens[gallery.swapToken]!.address, true, 'swap-expect', '06-swap.png');
  await swapShot(swap, net.kawal.fixtures[gallery.swapRefused]!, false, 'swap-refusal', '07-swap-refused.png');

  const svg = readFileSync(join(root, 'apps', 'web', 'public', 'favicon.svg'), 'utf8');
  const size = gallery.logoSize;
  const logo = await ctx.newPage();
  await logo.setViewportSize({ width: size, height: size });
  await logo.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await logo.screenshot({ path: join(out, 'logo.png'), omitBackground: true });
  process.stdout.write('docs/hantar/img/logo.png\n');
} finally {
  await browser.close();
}
copyFileSync(join(root, 'docs', 'architecture.png'), join(out, 'architecture.png'));
process.stdout.write('docs/hantar/img/architecture.png\n');
