// Captures the real screens used by the demo video (docs/hantar/SKRIP-VIDEO.md) into an output folder:
//   *.png        full-page screenshots of the live app, 1280 CSS px wide at device scale 1.5 (1920 px)
//   boxes.json   page heights and the boxes ({x, y, w, h}, CSS px) of the elements each scene scrolls to or points at
//   rpc.json     the raw answer of the first QIE RPC endpoint to eth_simulateV1
//   mcp.json     the raw answer of the live MCP endpoint to one kawal_simulate_transaction call
//   explorer-*.png  the QIE explorer page of the first swap sent as quoted (evidence/swaps.md) and of the refused buy
//                   (config/mainnet.json kawal.evidence.rejected)
// Usage: node scripts/capture-video.ts <out dir> [web origin]   (default https://kawal.sasateguh.com)
// GET pages only, plus one preview, two /swap quotes (read-only stand-in wallet, never signs) and one MCP call; every request to the app carries `x-kawal-internal: 1`
// so the capture is not counted in /stats (K16). The wallet used is the project's demo wallet from config/gallery.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from '@playwright/test';
import { prepareSwapContext, quote } from './lib/swap-capture.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outArg = process.argv[2];
if (!outArg) throw new Error('usage: node scripts/capture-video.ts <out dir> [web origin]');
const out = resolve(outArg);
const web = (process.argv[3] ?? 'https://kawal.sasateguh.com').replace(/\/$/, '');
const net = JSON.parse(readFileSync(join(root, 'config', 'mainnet.json'), 'utf8')) as {
  chainId: number;
  rpc: string[];
  tokens: Record<string, { address: string }>;
  explorer: { url: string };
  kawal: { fixtures: Record<string, string>; evidence: { rejected: string } };
};
const gallery = JSON.parse(readFileSync(join(root, 'config', 'gallery.json'), 'utf8')) as {
  previewFrom: string;
  previewSpender: string;
  previewToken: string;
  swapToken: string;
  swapRefused: string;
  swapAmount: string;
};
// First swap of evidence/swaps.md sent exactly as quoted and mined with success: its preview and its delivered amount are equal.
const asQuoted = readFileSync(join(root, 'evidence', 'swaps.md'), 'utf8')
  .split('\n')
  .map((l) => l.split('|').map((c) => c.trim()))
  .find((c) => c[2] === 'as quoted' && c[9] === 'success');
if (!asQuoted) throw new Error('evidence/swaps.md has no swap sent as quoted');
const swapTx = asQuoted[7]!.replace(/`/g, '');
// Explorer shots: viewport in CSS px, and the left edge of the page content (the explorer's side bar and logo are left out).
const EXPLORER = { width: 1280, height: 860, contentLeft: 92 };
const internal = { 'x-kawal-internal': '1', 'content-type': 'application/json' };

const pad = (hex: string) => hex.toLowerCase().replace(/^0x/, '').padStart(64, '0');
const approveAll = (spender: string) => '0x095ea7b3' + pad(spender) + 'f'.repeat(64);
const token = net.tokens[gallery.previewToken]!.address;
const approval = { from: gallery.previewFrom, to: token, data: approveAll(gallery.previewSpender), value: '0' };

type Box = { x: number; y: number; w: number; h: number };
const boxes: Record<string, Record<string, number | Box>> = {};
const boxOf = (page: Page, selector: string): Promise<Box | null> =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left), y: Math.round(r.top + window.scrollY), w: Math.round(r.width), h: Math.round(r.height) };
    }, undefined, { timeout: 5_000 })
    .catch(() => null);

async function shot(page: Page, name: string, marks: Record<string, string> = {}) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => window.scrollTo(0, 0));
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const found: Record<string, number | Box> = { height };
  for (const [key, selector] of Object.entries(marks)) {
    const box = await boxOf(page, selector);
    if (box) found[key] = box;
  }
  boxes[name] = found;
  await page.screenshot({ path: join(out, `${name}.png`), fullPage: true, timeout: 120_000 });
  process.stdout.write(`${name}.png ${JSON.stringify(found)}\n`);
}

mkdirSync(out, { recursive: true });

const rpc = await fetch(net.rpc[0]!, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_simulateV1', params: [{ blockStateCalls: [] }, 'latest'] }),
});
writeFileSync(join(out, 'rpc.json'), JSON.stringify({ url: net.rpc[0], answer: await rpc.json() }, null, 1));

const mcp = await fetch(`${web}/mcp`, {
  method: 'POST',
  headers: { ...internal, accept: 'application/json, text/event-stream' },
  body: JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'kawal_simulate_transaction', arguments: { ...approval, assumeFunded: true } },
  }),
});
writeFileSync(join(out, 'mcp.json'), JSON.stringify({ url: `${web}/mcp`, args: approval, answer: await mcp.json() }, null, 1));

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1.5,
    locale: 'en-US',
    colorScheme: 'dark',
  });
  await ctx.route('**/v1/**', (route) => route.continue({ headers: { ...route.request().headers(), 'x-kawal-internal': '1' } }));
  const page = await ctx.newPage();

  await page.goto(`${web}/tx?${new URLSearchParams({ ...approval, lang: 'en' })}`);
  await page.getByRole('checkbox').first().check();
  await page.getByTestId('run').click();
  await page.locator('.result-slot .result').first().waitFor({ timeout: 60_000 });
  await shot(page, 'tx-result', {
    result: '.result-slot',
    warnings: '.result-slot h2:has-text("Warnings"), .result-slot h3:has-text("Warnings")',
    changes: '.result-slot :text("What changes for the sender")',
  });

  const swapCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, locale: 'en-US', colorScheme: 'dark' });
  await prepareSwapContext(swapCtx, gallery.previewFrom, net.chainId);
  const swap = await swapCtx.newPage();
  const swapMarks = { result: '.result-slot', button: '[data-testid="swap-quote-btn"]' };
  await quote(swap, { web, token: net.tokens[gallery.swapToken]!.address, listed: true, amount: gallery.swapAmount, wait: 'swap-expect' });
  await shot(swap, 'swap-quote', { ...swapMarks, answer: '[data-testid="swap-expect"]' });
  await quote(swap, { web, token: net.kawal.fixtures[gallery.swapRefused]!, listed: false, amount: gallery.swapAmount, wait: 'swap-refusal' });
  await shot(swap, 'swap-refused', { ...swapMarks, answer: '[data-testid="swap-refusal"]' });

  await page.goto(`${web}/tokens?lang=en`);
  await page.getByTestId('board').waitFor({ timeout: 60_000 });
  const first = await page.locator('[data-testid="board"] a[href*="/token/"]').first().getAttribute('href');
  await shot(page, 'tokens', { board: '[data-testid="board"]' });
  await page.goto(new URL(first ?? '/tokens', web).toString());
  await page.getByTestId('token-report').waitFor({ timeout: 60_000 });
  await shot(page, 'token', { report: '[data-testid="token-report"]', attested: '[data-testid="attested"]' });

  await page.goto(`${web}/?lang=en`);
  await page.getByTestId('home-use').waitFor({ timeout: 60_000 });
  await shot(page, 'home-use', { use: '[data-testid="home-use"]' });
  await page.goto(`${web}/judge?lang=en`);
  await shot(page, 'judge', { main: 'main' });

  // The explorer is a third-party site: plain GETs, no header of ours, viewport-sized shots (its pages scroll inside panels).
  const { width, height, contentLeft } = EXPLORER;
  const ex = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1.5, locale: 'en-US', colorScheme: 'dark' });
  const exPage = await ex.newPage();
  for (const [name, hash] of [['explorer-swap', swapTx], ['explorer-refused', net.kawal.evidence.rejected]] as const) {
    await exPage.goto(`${net.explorer.url.replace(/\/$/, '')}/tx/${hash}`, { waitUntil: 'networkidle', timeout: 90_000 }).catch(() => undefined);
    await exPage.waitForTimeout(3_000);
    const clip = { x: contentLeft, y: 0, width: width - contentLeft, height };
    await exPage.screenshot({ path: join(out, `${name}.png`), clip, timeout: 120_000 });
    boxes[name] = { height: Math.round((height * width) / clip.width) }; // shown 1280 CSS px wide in the video
    process.stdout.write(`${name}.png\n`);
  }
  await ex.close();
} finally {
  await browser.close();
}
writeFileSync(join(out, 'boxes.json'), JSON.stringify(boxes, null, 1) + '\n');
