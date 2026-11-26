// Writes the pitch deck's product images to deck/img/, cropped close to the part that matters so it reads large on a
// slide (the deck engine gives a picture a fixed share of the slide; a full-page screenshot shrinks to small text):
//   cover.png          the home page's saved answer: wallet ask, verdict and the first warning      (slide 1)
//   refused.png        /swap with Kawal's untradeable test token: the refusal before signing       (slide 3)
//   preview.png        /tx: the outcome and warnings of an unlimited approval                       (slide 4)
//   en-phone.png, ms-phone.png  the same preview on an iPhone 13 screen, English and Malay          (slide 7)
// Usage: node scripts/render-deck-shots.ts [web origin]   (default https://kawal.sasateguh.com)
// Every /v1 request carries `x-kawal-internal: 1`, so these visits are not counted in /stats. The swap shot uses the
// read-only stand-in wallet from scripts/lib/swap-capture.ts: it asks for a quote and never signs or sends.
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices, type Locator, type Page } from '@playwright/test';
import { prepareSwapContext, quote } from './lib/swap-capture.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const web = (process.argv[2] ?? 'https://kawal.sasateguh.com').replace(/\/$/, '');
const out = join(root, 'deck', 'img');
const read = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const net = read('config/mainnet.json') as { chainId: number; tokens: Record<string, { address: string }>; kawal: { fixtures: Record<string, string> } };
const gallery = read('config/gallery.json') as {
  previewFrom: string;
  previewSpender: string;
  previewToken: string;
  swapRefused: string;
  swapAmount: string;
  deckShots: { desktop: { width: number; height: number }; narrow: { width: number; height: number }; scale: number; margin: number; maxHeight: number; refusedHeight: number; phoneHeight: number };
};
const cfg = gallery.deckShots;

const pad = (hex: string) => hex.toLowerCase().replace(/^0x/, '').padStart(64, '0');
const approveAll = (spender: string) => '0x095ea7b3' + pad(spender) + 'f'.repeat(64);
const previewUrl = (lang: string) =>
  `${web}/tx?${new URLSearchParams({
    from: gallery.previewFrom,
    to: net.tokens[gallery.previewToken]!.address,
    data: approveAll(gallery.previewSpender),
    value: '0',
    lang,
  })}`;

/** Screenshot of one element plus a small margin, cut at `maxHeight` CSS pixels from its top. The sticky header is
 *  set static first (through the CSSOM, which the page's CSP allows), so it never lands on top of the crop. */
async function crop(page: Page, el: Locator, name: string, maxHeight: number) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.querySelector<HTMLElement>('.hdr')?.style.setProperty('position', 'static'));
  const box = await el.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
  });
  const m = cfg.margin;
  await page.screenshot({
    path: join(out, name),
    fullPage: true,
    clip: { x: Math.max(0, box.x - m), y: Math.max(0, box.y - m), width: box.width + 2 * m, height: Math.min(box.height, maxHeight) + 2 * m },
  });
  process.stdout.write(`deck/img/${name}\n`);
}

async function runPreview(page: Page, lang: string) {
  await page.goto(previewUrl(lang));
  await page.getByRole('checkbox').first().check();
  await page.getByTestId('run').click();
  await page.locator('.result-slot .result').first().waitFor({ timeout: 60_000 });
}

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  const opts = { viewport: cfg.desktop, deviceScaleFactor: cfg.scale, locale: 'en-US', colorScheme: 'dark' as const };
  const ctx = await browser.newContext(opts);
  await ctx.route('**/v1/**', (route) => route.continue({ headers: { ...route.request().headers(), 'x-kawal-internal': '1' } }));
  const page = await ctx.newPage();

  await page.goto(`${web}/?lang=en`);
  const frame = page.locator('.answer-frame');
  await frame.locator('.stamp').first().waitFor({ timeout: 60_000 });
  const firstWarning = await frame.locator('.frame-warnings > li').first().boundingBox();
  const top = (await frame.boundingBox())!.y;
  await crop(page, frame, 'cover.png', firstWarning ? firstWarning.y + firstWarning.height + 4 - cfg.margin - top : cfg.maxHeight);

  const narrow = { ...opts, viewport: cfg.narrow };
  const slim = await browser.newContext(narrow);
  await slim.route('**/v1/**', (route) => route.continue({ headers: { ...route.request().headers(), 'x-kawal-internal': '1' } }));
  const slimPage = await slim.newPage();
  await runPreview(slimPage, 'en');
  await crop(slimPage, slimPage.locator('.result-slot .result').first(), 'preview.png', cfg.maxHeight);

  const swapCtx = await browser.newContext(narrow);
  await prepareSwapContext(swapCtx, gallery.previewFrom, net.chainId);
  const swap = await swapCtx.newPage();
  await quote(swap, { web, token: net.kawal.fixtures[gallery.swapRefused]!, listed: false, amount: gallery.swapAmount, wait: 'swap-refusal' });
  await crop(swap, swap.locator('.result-slot'), 'refused.png', cfg.refusedHeight);

  const d = devices['iPhone 13'];
  const iphone = { viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, userAgent: d.userAgent };
  for (const lang of ['en', 'ms']) {
    const phone = await browser.newContext({ ...iphone, colorScheme: 'dark' });
    await phone.route('**/v1/**', (route) => route.continue({ headers: { ...route.request().headers(), 'x-kawal-internal': '1' } }));
    const p = await phone.newPage();
    await runPreview(p, lang);
    await p.locator('.result-slot').evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 72));
    await p.waitForLoadState('networkidle').catch(() => undefined);
    await p.screenshot({ path: join(out, `${lang}-phone.png`), clip: { x: 0, y: 0, width: iphone.viewport.width, height: cfg.phoneHeight } });
    process.stdout.write(`deck/img/${lang}-phone.png\n`);
    await phone.close();
  }
} finally {
  await browser.close();
}
