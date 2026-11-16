// Renders docs/architecture.svg to docs/architecture.png (1600×1000 at 2× scale) with Playwright's Chromium.
// Usage: node scripts/render-architecture.ts   (Node 22 runs TypeScript directly)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const svg = readFileSync(join(root, 'docs', 'architecture.svg'), 'utf8');
const width = Number(/width="(\d+)"/.exec(svg)?.[1]);
const height = Number(/height="(\d+)"/.exec(svg)?.[1]);
if (!width || !height) throw new Error('architecture.svg needs numeric width and height');

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  await page.setContent(`<!doctype html><body style="margin:0;background:#0f1211">${svg}</body>`);
  await page.locator('svg').first().screenshot({ path: join(root, 'docs', 'architecture.png') });
} finally {
  await browser.close();
}
process.stdout.write(`docs/architecture.png ${width}×${height} @2x\n`);
