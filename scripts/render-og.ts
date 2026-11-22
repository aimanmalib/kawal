// Writes the link preview cards (og:image) to apps/web/public/og-<language>.png with Playwright's Chromium.
// One card per language in config/share.json image.paths; the text comes from config/i18n (app.name, app.tagline,
// web.og.description), the colours from apps/web/src/styles/tokens.css and the mark from apps/web/public/favicon.svg.
// The font is the Hanken Grotesk package the web app already installs; nothing is downloaded.
// Usage: node scripts/render-og.ts [--max-kb=N]   (N overrides image.maxKb, e.g. to see the size check fail)
// Exits non-zero, without writing that card, when a card is not width×height, is larger than maxKb,
// when its text overflows the card, or when a text colour is below 4.5:1 contrast against the background.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = <T>(...p: string[]) => JSON.parse(readFileSync(join(root, ...p), 'utf8')) as T;

const share = readJson<{
  origin: string;
  image: { width: number; height: number; maxKb: number; paths: Record<string, string> };
}>('config', 'share.json');
const maxArg = process.argv.find((a) => a.startsWith('--max-kb='));
const maxKb = maxArg ? Number(maxArg.slice('--max-kb='.length)) : share.image.maxKb;
const { width, height } = share.image;

// Colour tokens: the first definition of each custom property in tokens.css (the :root block).
const tokensCss = readFileSync(join(root, 'apps', 'web', 'src', 'styles', 'tokens.css'), 'utf8');
function token(name: string): string {
  const m = tokensCss.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`));
  if (!m) throw new Error(`tokens.css: --${name} is not a #rrggbb colour`);
  return m[1]!;
}
const colour = { bg: token('bg'), surface: token('surface'), line: token('line'), accent: token('accent'), text: token('text'), text2: token('text-2') };

// WCAG 2 relative luminance and contrast ratio.
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

const problems: string[] = [];
for (const [name, fg] of [['text', colour.text], ['text-2', colour.text2], ['accent', colour.accent]] as const) {
  for (const [bgName, bg] of [['bg', colour.bg], ['surface', colour.surface]] as const) {
    const ratio = contrast(fg, bg);
    process.stdout.write(`contrast --${name} on --${bgName}: ${ratio.toFixed(2)}:1\n`);
    if (ratio < 4.5) problems.push(`--${name} on --${bgName} is ${ratio.toFixed(2)}:1, below 4.5:1`);
  }
}

const require = createRequire(join(root, 'apps', 'web', 'package.json'));
const fontDir = join(dirname(require.resolve('@fontsource-variable/hanken-grotesk/package.json')), 'files');
const font = (file: string) => readFileSync(join(fontDir, file)).toString('base64');
const fontFace = ['latin', 'latin-ext']
  .map(
    (subset) => `@font-face{font-family:'Hanken Grotesk';font-weight:100 900;font-style:normal;font-display:block;` +
      `src:url(data:font/woff2;base64,${font(`hanken-grotesk-${subset}-wght-normal.woff2`)}) format('woff2');}`,
  )
  .join('');
const mark = readFileSync(join(root, 'apps', 'web', 'public', 'favicon.svg'), 'utf8');
const host = new URL(share.origin).host;

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function card(lang: string): string {
  const msg = readJson<{ app: { name: string; tagline: string }; web: { og: { description: string } } }>('config', 'i18n', `${lang}.json`);
  return `<!doctype html><html lang="${escape(lang)}"><head><meta charset="utf-8"><style>
${fontFace}
*{box-sizing:border-box;margin:0}
html,body{width:${width}px;height:${height}px;background:${colour.bg};overflow:hidden}
body{font-family:'Hanken Grotesk',sans-serif;color:${colour.text};-webkit-font-smoothing:antialiased}
.card{position:absolute;inset:0;padding:64px 72px 56px;display:flex;flex-direction:column;
  background:radial-gradient(900px 520px at 100% 0%,${colour.surface} 0%,${colour.bg} 70%)}
.card::before{content:'';position:absolute;left:0;top:0;bottom:0;width:10px;background:${colour.accent}}
.brand{display:flex;align-items:center;gap:20px}
.brand svg{width:76px;height:76px;flex:none;border-radius:16px;box-shadow:0 0 0 2px ${colour.line}}
.name{font-size:44px;font-weight:700;letter-spacing:-0.01em}
.body{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:24px;max-width:1000px;overflow:hidden}
h1{font-size:60px;line-height:1.08;font-weight:700;letter-spacing:-0.02em;text-wrap:balance}
p{font-size:28px;line-height:1.35;color:${colour.text2};text-wrap:pretty}
.foot{display:flex;align-items:center;gap:14px;font-size:26px;font-weight:600;color:${colour.accent}}
.foot::before{content:'';width:40px;height:4px;border-radius:2px;background:${colour.accent}}
</style></head><body><div class="card">
<div class="brand">${mark}<span class="name">${escape(msg.app.name)}</span></div>
<div class="body" data-fit><h1>${escape(msg.app.tagline)}</h1><p>${escape(msg.web.og.description)}</p></div>
<div class="foot">${escape(host)}</div>
</div></body></html>`;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  for (const [lang, path] of Object.entries(share.image.paths)) {
    await page.setContent(card(lang));
    await page.evaluate(() => document.fonts.ready);
    const fit = await page.evaluate(() => {
      const box = document.querySelector('[data-fit]') as HTMLElement;
      const fonts = [...document.fonts].filter((f) => f.status === 'loaded').length;
      const card = document.querySelector('.card') as HTMLElement;
      return { overflow: box.scrollHeight > box.clientHeight || card.scrollHeight > card.clientHeight, fonts };
    });
    if (fit.fonts === 0) problems.push(`${lang}: the card font did not load`);
    if (fit.overflow) problems.push(`${lang}: the card text overflows ${width}×${height}; shorten it in config/i18n`);
    const png = await page.screenshot({ type: 'png' });
    const w = png.readUInt32BE(16);
    const h = png.readUInt32BE(20);
    const kb = png.length / 1024;
    const file = join('apps', 'web', 'public', path.replace(/^\//, ''));
    process.stdout.write(`${file}: ${w}×${h}, ${kb.toFixed(1)} KB (limit ${maxKb} KB)\n`);
    if (w !== width || h !== height) problems.push(`${lang}: card is ${w}×${h}, expected ${width}×${height}`);
    if (kb > maxKb) problems.push(`${lang}: card is ${kb.toFixed(1)} KB, above ${maxKb} KB`);
    if (problems.length) continue; // write nothing once any check has failed
    writeFileSync(join(root, file), png);
  }
} finally {
  await browser.close();
}

if (problems.length) {
  for (const p of problems) process.stderr.write(`render-og: ${p}\n`);
  process.exit(1);
}
