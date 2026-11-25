// Writes the screenshots of docs/GUIDE.md (English) and docs/GUIDE.ms.md (Malay) to docs/guide/: the five steps a
// new user takes, captured from the live site in WebKit at iPhone 13 size, one set per language, saved as WebP.
//   1-paste    the home page box            2-preview   a preview that has run (the /judge example)
//   3-token    a token report (the test token that cannot be sold)
//   4-swap     a guarded swap quote          5-approvals the approvals a wallet has given
// Usage: node scripts/render-guide.ts [web origin]   (default: `site` in config/measure.json; needs ffmpeg)
// Every /v1 request carries the internal header, so these visits are not counted in /stats (K16). The swap step
// connects a stand-in wallet that only reports the demo wallet's address: it asks for a quote and never signs.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { devices, webkit, type Page } from '@playwright/test';
import { readJson, root } from './lib/measured.ts';
import { prepareSwapContext, quote } from './lib/swap-capture.ts';

const measure = readJson<{ site: string }>('config', 'measure.json');
const web = (process.argv[2] ?? measure.site).replace(/\/$/, '');
const net = readJson<{ chainId: number; tokens: Record<string, { address: string }>; attesters: { kawal: string }; qiedex: { router: string }; kawal: { fixtures: Record<string, string> } }>('config', 'mainnet.json');
const gallery = readJson<{ previewFrom: string; swapToken: string; swapRefused: string; swapAmount: string }>('config', 'gallery.json');
const i18n = { en: readJson<{ web: { wallet: { connect: string } } }>('config', 'i18n', 'en.json'), ms: readJson<{ web: { wallet: { connect: string } } }>('config', 'i18n', 'ms.json') };
const out = join(root, 'docs', 'guide');
const QUALITY = '72';

// The same call as the /judge example: the demo wallet approves the QIEDEX router to spend all of its QUSDC.
const approve = '0x095ea7b3' + net.qiedex.router.slice(2).toLowerCase().padStart(64, '0') + 'f'.repeat(64);

async function save(page: Page, name: string) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  const png = join(out, name + '.png');
  await page.screenshot({ path: png });
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', png, '-quality', QUALITY, join(out, name + '.webp')]);
  rmSync(png);
  process.stdout.write(`docs/guide/${name}.webp\n`);
}

const toTop = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 112));

mkdirSync(out, { recursive: true });
const browser = await webkit.launch();
try {
  for (const lang of ['en', 'ms'] as const) {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], colorScheme: 'dark' });
    await prepareSwapContext(ctx, gallery.previewFrom, net.chainId);
    const page = await ctx.newPage();

    await page.goto(`${web}/?lang=${lang}`);
    await page.locator('#omni').waitFor();
    await save(page, `${lang}-1-paste`);

    const q = new URLSearchParams({ from: net.attesters.kawal, to: net.tokens.qusdc!.address, data: approve, value: '0', run: '1', lang });
    await page.goto(`${web}/tx?${q}`);
    await page.getByTestId('preview').waitFor({ timeout: 90_000 });
    await toTop(page, '[data-testid="preview"]');
    await save(page, `${lang}-2-preview`);

    await page.goto(`${web}/token/${net.kawal.fixtures[gallery.swapRefused]}?lang=${lang}`);
    await page.getByTestId('token-report').waitFor({ timeout: 90_000 });
    await toTop(page, '[data-testid="token-report"]');
    await save(page, `${lang}-3-token`);

    await quote(page, { web, token: net.tokens[gallery.swapToken]!.address, listed: true, amount: gallery.swapAmount, wait: 'swap-expect', lang, connectLabel: i18n[lang].web.wallet.connect });
    await toTop(page, '.result-slot');
    await save(page, `${lang}-4-swap`);

    await page.goto(`${web}/approvals/${gallery.previewFrom}?lang=${lang}`);
    await page.getByTestId('approvals-report').waitFor({ timeout: 90_000 });
    await toTop(page, '[data-testid="approvals-report"]');
    await save(page, `${lang}-5-approvals`);
    await ctx.close();
  }
} finally {
  await browser.close();
}
