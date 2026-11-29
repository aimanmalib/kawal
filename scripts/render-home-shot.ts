// Writes apps/web/public/shots/swap-refused.webp, the home page's picture of a buy KawalRouter refuses, from the live
// /swap page (dark theme) through the read-only capture wallet of scripts/lib/swap-capture.ts, then points
// config/gallery.json homeMedia.shot at the new file (size and a content hash in the URL, so caches take the new one).
// Every /v1 request carries the internal header, so nothing is counted in /stats. Nothing is signed or sent.
// Usage: node scripts/render-home-shot.ts [site]   (default: `site` in config/measure.json)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { readJson, root } from './lib/measured.ts';
import { prepareSwapContext, quote } from './lib/swap-capture.ts';

type Shot = { src: string; width: number; height: number };
const gallery = readJson<{ previewFrom: string; swapRefused: string; swapAmount: string; homeMedia: { shot: Shot } }>('config', 'gallery.json');
const net = readJson<{ chainId: number; kawal: { fixtures: Record<string, string> } }>('config', 'mainnet.json');
const measure = readJson<{ site: string }>('config', 'measure.json');
const web = (process.argv[2] ?? measure.site).replace(/\/$/, '');
const token = net.kawal.fixtures[gallery.swapRefused];
if (!token) throw new Error(`no fixture "${gallery.swapRefused}" in config/mainnet.json kawal.fixtures`);

const browser = await chromium.launch();
const tmp = mkdtempSync(join(tmpdir(), 'kawal-home-shot-'));
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', colorScheme: 'dark' });
  await prepareSwapContext(ctx, gallery.previewFrom, net.chainId);
  const page = await ctx.newPage();
  await quote(page, { web, token, listed: false, amount: gallery.swapAmount, wait: 'swap-refusal' });
  // The answer only, from the refusal to the "Sign anyway" button with a margin, as on the home page since decision 0038.
  const top = await page.getByTestId('swap-refusal').boundingBox();
  const end = await page.locator('.result-slot').getByRole('button', { name: 'Sign anyway' }).boundingBox();
  if (!top || !end) throw new Error('no refusal or no "Sign anyway" button on screen');
  const pad = 24;
  // boundingBox() is relative to the viewport; a full-page clip is relative to the document.
  const [sx, sy] = await page.evaluate(() => [window.scrollX, window.scrollY]);
  const box = { x: top.x + sx - pad, y: top.y + sy - pad, width: top.width + 2 * pad, height: end.y + end.height - top.y + 2 * pad };
  const png = join(tmp, 'shot.png');
  await page.screenshot({ path: png, clip: box, fullPage: true });
  const out = join(root, 'apps/web/public/shots/swap-refused.webp');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', png, '-quality', '82', out]);
  const hash = createHash('sha256').update(readFileSync(out)).digest('hex').slice(0, 12);
  const path = join(root, 'config/gallery.json');
  const raw = readFileSync(path, 'utf8');
  const shot: Shot = { src: `/shots/swap-refused.webp?v=${hash}`, width: Math.round(box.width), height: Math.round(box.height) };
  const before = JSON.stringify(gallery.homeMedia.shot, null, 2).replace(/\n/g, '\n    ');
  const after = JSON.stringify(shot, null, 2).replace(/\n/g, '\n    ');
  if (!raw.includes(before)) throw new Error('config/gallery.json homeMedia.shot is not where this script expects it');
  writeFileSync(path, raw.replace(before, after));
  process.stdout.write(`apps/web/public/shots/swap-refused.webp ${shot.width}x${shot.height} ${shot.src}\n`);
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
