// Accessibility and phone fit across every page, measured in the rendered page rather than read from the tokens:
// text contrast against the background actually behind it (WCAG 2.2 AA: 4.5:1, 3:1 for large text), form field
// borders (3:1), the keyboard path (skip link, every control reachable with a visible focus ring that stays on
// screen), and no sideways scroll at 320 px after scrolling, in both languages. The API is answered from e2e/fixtures.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mockApi } from './mock-api';

const root = join(import.meta.dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const fixture = (name: string) => read(`e2e/fixtures/${name}.json`);
const mainnet = JSON.parse(read('config/mainnet.json')) as { tokens: { qusdc: { address: string } } };
const shots = process.env.AUTOPILOT_BUKTI_DIR;

/** Every route the site serves, filled with data where the page has any. */
const PAGES = [
  '/',
  '/tx?data=0x' + 'ab'.repeat(200),
  '/token/' + mainnet.tokens.qusdc.address,
  '/tokens',
  '/approvals/alice.qie',
  '/lend/alice.qie',
  '/watch',
  '/swap',
  '/status',
  '/stats',
  '/docs',
  '/plans',
  '/judge',
  '/pitch',
  '/nope',
];

async function serve(page: Page) {
  await mockApi(page);
  await page.route('**/v1/status*', (r) => r.fulfill({ contentType: 'application/json', body: fixture('status') }));
  await page.route('**/v1/stats*', (r) => r.fulfill({ contentType: 'application/json', body: fixture('stats') }));
  await page.route('**/v1/watch/global/feed*', (r) => r.fulfill({ contentType: 'application/json', body: '{"id":"global","title":"m","items":[]}' }));
  await page.route('**/openapi.json*', (r) => {
    const lang = new URL(r.request().url()).searchParams.get('lang') === 'ms' ? 'ms' : 'en';
    return r.fulfill({ contentType: 'application/json', body: fixture('openapi-' + lang) });
  });
}

async function settle(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('main h1').first()).toBeVisible();
}

interface Low {
  text: string;
  ratio: number;
  need: number;
  fg: string;
  bg: string;
}

/**
 * Contrast of every visible text run on the page. The background is the stack of ancestor backgrounds
 * composited over the page colour; text colour alpha is composited over that. Disabled controls are
 * exempt (WCAG 1.4.3).
 */
function measureContrast(): { checked: number; min: number; low: Low[] } {
  type Rgba = [number, number, number, number];
  const parse = (c: string): Rgba => {
    const m = /rgba?\(([^)]+)\)/.exec(c);
    if (!m) return [0, 0, 0, 0];
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [p[0], p[1], p[2], p[3] ?? 1];
  };
  const over = (top: Rgba, under: Rgba): Rgba => {
    const a = top[3];
    return [top[0] * a + under[0] * (1 - a), top[1] * a + under[1] * (1 - a), top[2] * a + under[2] * (1 - a), 1];
  };
  const lum = (c: Rgba) => {
    const ch = c.slice(0, 3).map((v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const page = parse(getComputedStyle(document.documentElement).backgroundColor);
  const base: Rgba = page[3] > 0 ? page : parse(getComputedStyle(document.body).backgroundColor);
  const backdrop = (el: Element): Rgba => {
    const layers: Rgba[] = [];
    for (let e: Element | null = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 1) break;
    }
    return layers.reverse().reduce<Rgba>((under, top) => over(top, under), base);
  };
  const hex = (c: Rgba) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const seen = new Set<Element>();
  const low: Low[] = [];
  let min = 21;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || seen.has(el) || !n.textContent?.trim()) continue;
    seen.add(el);
    if (el.closest('script, style, noscript, [hidden], .skip, :disabled, [aria-disabled="true"]')) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) continue;
    const st = getComputedStyle(el);
    if (st.visibility !== 'visible' || Number(st.opacity) === 0) continue;
    const bg = backdrop(el);
    const fg = over(parse(st.color), bg);
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const size = parseFloat(st.fontSize);
    const need = size >= 24 || (size >= 18.66 && Number(st.fontWeight) >= 700) ? 3 : 4.5;
    min = Math.min(min, ratio);
    if (ratio < need) low.push({ text: n.textContent.trim().slice(0, 40), ratio: Math.round(ratio * 100) / 100, need, fg: hex(fg), bg: hex(bg) });
  }
  // Form fields are found by their border (WCAG 1.4.11): 3:1 against the field's fill and against what is around it.
  for (const el of document.querySelectorAll('.input')) {
    if (el.getClientRects().length === 0) continue;
    const st = getComputedStyle(el);
    const outside = el.parentElement ? backdrop(el.parentElement) : base;
    const edge = over(parse(st.borderTopColor), outside);
    const fill = over(parse(st.backgroundColor), outside);
    for (const [name, against] of [['outside', outside], ['fill', fill]] as const) {
      const [hi, lo] = [lum(edge), lum(against)].sort((a, b) => b - a);
      const ratio = (hi + 0.05) / (lo + 0.05);
      if (ratio < 3) low.push({ text: `field #${el.id} border vs ${name}`, ratio: Math.round(ratio * 100) / 100, need: 3, fg: hex(edge), bg: hex(against) });
    }
  }
  return { checked: seen.size, min: Math.round(min * 100) / 100, low };
}

async function noSideScroll(page: Page, where: string) {
  const s = await page.evaluate(() => {
    const client = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > client + 0.5);
    return { scroll: document.documentElement.scrollWidth, client, wide: wide.slice(-3).map((e) => e.tagName + '.' + e.className) };
  });
  expect(s.scroll, `${where}: ${s.wide.join(' ')}`).toBeLessThanOrEqual(s.client);
}

test.beforeEach(async ({ page }) => {
  // Each test below walks every page in PAGES (and some in both languages): give it three times the default time.
  test.slow();
  await serve(page);
});

for (const lang of ['en', 'ms']) {
  test(`text contrast meets WCAG AA on every page (${lang})`, async ({ page }, info) => {
    if (lang === 'ms') await page.addInitScript(() => localStorage.setItem('kawal.lang', 'ms'));
    const report: Record<string, { checked: number; min: number }> = {};
    const low: string[] = [];
    for (const path of PAGES) {
      await settle(page, path);
      // Open every closed disclosure so text inside is measured too.
      await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
      const m = await page.evaluate(measureContrast);
      report[path.split('?')[0]] = { checked: m.checked, min: m.min };
      for (const l of m.low) low.push(`${path.split('?')[0]} "${l.text}" ${l.fg} on ${l.bg} = ${l.ratio} < ${l.need}`);
    }
    if (shots) writeFileSync(join(shots, `kawal-p4a-contrast-${info.project.name}-${lang}.json`), JSON.stringify(report, null, 1));
    expect(low, low.join('\n')).toEqual([]);
    for (const [path, r] of Object.entries(report)) expect(r.checked, path).toBeGreaterThan(3);
  });
}

test('no page scrolls sideways at 320 px after scrolling, in either language', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const lang of ['en', 'ms']) {
    for (const path of PAGES) {
      await settle(page, path);
      if (lang === 'ms' && path === PAGES[0]) {
        await page.getByRole('group', { name: /language|bahasa/i }).getByRole('button', { name: 'MS' }).click();
        await expect(page.locator('html')).toHaveAttribute('lang', 'ms');
      }
      await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
      await noSideScroll(page, `${lang} ${path.split('?')[0]}`);
    }
  }
});

test('the keyboard reaches every control with a visible focus ring that stays on screen', async ({ page, browserName }, info) => {
  // Desktop Chromium follows the platform rule that Tab visits links; Safari on a phone has no Tab key.
  test.skip(browserName !== 'chromium', 'keyboard path is checked on desktop');
  await settle(page, '/');
  await page.keyboard.press('Tab');
  const skip = page.locator('.skip');
  await expect(skip).toBeFocused();
  const box = await skip.boundingBox();
  expect(box && box.y >= 0, 'skip link shows when focused').toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();

  for (const path of PAGES) {
    await settle(page, path);
    const total = await page.evaluate(
      () =>
        [...document.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input:not(:disabled), select, textarea, summary, [tabindex="0"]')].filter(
          (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible',
        ).length,
    );
    const visited = new Set<string>();
    for (let i = 0; i < total + 2; i++) {
      await page.keyboard.press('Tab');
      const f = await page.evaluate(() => {
        const e = document.activeElement as HTMLElement | null;
        if (!e || e === document.body) return null;
        const st = getComputedStyle(e);
        const r = e.getBoundingClientRect();
        return {
          key: e.tagName + ':' + (e.id || e.getAttribute('href') || e.textContent?.trim().slice(0, 30)) + ':' + Math.round(r.x) + ',' + Math.round(r.y + scrollY),
          ring: st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) >= 2,
          inside: r.left >= -1 && r.right <= document.documentElement.clientWidth + 1 && r.width > 0,
        };
      });
      if (!f) continue;
      expect(f.ring, `${path} focus ring on ${f.key}`).toBe(true);
      expect(f.inside, `${path} focused ${f.key} on screen`).toBe(true);
      visited.add(f.key);
    }
    // Every focusable control is visited once before the cycle wraps (the skip link is included).
    expect(visited.size, path).toBeGreaterThanOrEqual(total);
  }
  if (shots) await page.screenshot({ path: join(shots, `kawal-p4a-${info.project.name}-focus.png`) });
});
