// Prints /pitch to docs/hantar/kawal-pitch.pdf with Playwright's Chromium: one 1280×720 page per slide.
// Usage: node scripts/render-pitch.ts [web origin] [api origin]
//   web origin  where the built app is served (default http://127.0.0.1:4317, e.g. `vite preview`)
//   api origin  optional; /v1 requests are answered from here, marked internal so they are not counted (K16)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const web = process.argv[2] ?? 'http://127.0.0.1:4317';
const api = process.argv[3];
const slides = (JSON.parse(readFileSync(join(root, 'config', 'judge.json'), 'utf8')) as { slides: unknown[] }).slides.length;
const out = join(root, 'docs', 'hantar', 'kawal-pitch.pdf');

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  if (api) {
    await page.route('**/v1/**', async (route) => {
      const url = new URL(route.request().url());
      const res = await fetch(api + url.pathname + url.search, { headers: { 'x-kawal-internal': '1', 'accept-language': 'en' } });
      await route.fulfill({ status: res.status, contentType: res.headers.get('content-type') ?? 'application/json', body: await res.text() });
    });
  }
  await page.goto(`${web}/pitch?lang=en`);
  await page.getByTestId('slide').nth(slides - 1).waitFor();
  await page.getByTestId('pitch-usage').waitFor({ timeout: 15_000 }).catch(() => undefined);
  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  if (pages !== slides) throw new Error(`expected ${slides} pages, got ${pages}`);
  writeFileSync(out, pdf);
  process.stdout.write(`docs/hantar/kawal-pitch.pdf: ${pages} pages\n`);
} finally {
  await browser.close();
}
