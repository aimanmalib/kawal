// /judge and /pitch from fixtures: the footer links, ten numbered steps with the live eth_simulateV1 answer and
// the command to repeat it, contract and transaction rows that say "not deployed yet" while config has no
// address and link the explorer once it has one, facts quoted from docs/MEASURED.md, both rubrics, Malay text, eight slides that print as eight
// 16:9 pages, and no side scroll at 320 px after scrolling.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mockApi } from './mock-api';

const root = join(import.meta.dirname, '..');
const read = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const text = { en: read('config/i18n/en.json').web, ms: read('config/i18n/ms.json').web };
const judge = read('config/judge.json') as { rubrics: { id: string; criteria: unknown[] }[]; slides: unknown[] };
const mainnet = read('config/mainnet.json') as {
  rpc: string[];
  explorer: { url: string };
  kawal: { router: string | null; attest: string | null; lens: string | null; evidence: { rejected: string | null; guarded: string | null } };
};
const status = read('e2e/fixtures/status.json') as { gap: { code: number; message: string } };
const measured = readFileSync(join(root, 'docs/MEASURED.md'), 'utf8');
const shots = process.env.AUTOPILOT_BUKTI_DIR;

async function serve(page: Page) {
  await mockApi(page);
  await page.route('**/v1/status*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(status) }));
  await page.route('**/v1/stats*', (r) => r.fulfill({ contentType: 'application/json', body: readFileSync(join(root, 'e2e/fixtures/stats.json'), 'utf8') }));
}

async function noSideScroll(page: Page, where: string) {
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const s = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(s.scroll, where).toBeLessThanOrEqual(s.client);
}

test('judge page walks ten checks with the live gap, the contracts, measured facts and both rubrics', async ({ page }, info) => {
  await serve(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.locator('.ftr').getByRole('link', { name: text.en.nav.judge }).click();
  await expect(page).toHaveURL(/\/judge$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text.en.judge.title);
  await expect(page.locator('.judge-step')).toHaveCount(10);

  await expect(page.getByTestId('judge-gap')).toContainText(String(status.gap.code));
  await expect(page.getByTestId('judge-gap')).toContainText(status.gap.message);
  await expect(page.locator('#gap pre')).toContainText(`curl -s -X POST ${mainnet.rpc[0]}`);
  const gapFact = /- (Endpoints without .*)/.exec(measured)![1]!.replace(/`/g, '');
  await expect(page.locator('#gap .judge-facts')).toContainText(gapFact);

  const { router, attest, lens, evidence } = mainnet.kawal;
  for (const [testId, values, kind] of [
    ['judge-contracts', [router, attest, lens], 'address'],
    ['judge-evidence', [evidence.rejected, evidence.guarded], 'tx'],
  ] as const) {
    for (const v of values) {
      if (v === null) await expect(page.getByTestId(testId)).toContainText(text.en.judge.pending);
      else await expect(page.getByTestId(testId).getByRole('link', { name: v })).toHaveAttribute('href', `${mainnet.explorer.url}/${kind}/${v}`);
    }
  }
  await expect(page.locator('#measured h3')).toHaveCount((measured.match(/:start -->/g) ?? []).length);
  for (const r of judge.rubrics) {
    await expect(page.locator('.judge-rubric', { hasText: text.en.judge.rubrics[r.id].name }).locator('dl > div')).toHaveCount(r.criteria.length);
  }
  await noSideScroll(page, '/judge at 320 px');
  // Viewport only: at 320 px the whole page is taller than the 32767 px a WebKit screenshot can be.
  if (shots) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(shots, `judge-${info.project.name}.png`) });
  }

  await page.getByRole('link', { name: text.en.judge.preview.open }).click();
  await expect(page).toHaveURL(/\/tx\?/);

  await page.goto('/judge?lang=ms');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(text.ms.judge.title);
  await noSideScroll(page, '/judge ms at 320 px');
});

test('pitch shows eight slides and prints one 16:9 page per slide', async ({ page, browserName }, info) => {
  await serve(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/pitch');
  await expect(page.getByTestId('slide')).toHaveCount(judge.slides.length);
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText(text.en.pitch.problem.title);
  await expect(page.getByTestId('pitch-usage')).toBeVisible();
  await noSideScroll(page, '/pitch at 320 px');
  if (shots) await page.screenshot({ path: join(shots, `pitch-${info.project.name}.png`), fullPage: true });

  if (browserName !== 'chromium') return;
  await page.emulateMedia({ media: 'print' });
  const sizes = await page.getByTestId('slide').evaluateAll((els) => els.map((e) => [e.getBoundingClientRect().width, e.getBoundingClientRect().height]));
  expect(sizes).toHaveLength(judge.slides.length);
  for (const [w, h] of sizes) expect([w, h]).toEqual([1280, 720]);
  // Nothing on a printed slide may run past its frame: the PDF would cut it off.
  const overflow = await page.getByTestId('slide').evaluateAll((els) =>
    els
      .filter((e) => {
        const box = e.getBoundingClientRect();
        const inner = box.bottom - parseFloat(getComputedStyle(e).paddingBottom);
        return [...e.querySelectorAll('li, p, h2, h3')].some((x) => x.getBoundingClientRect().bottom > inner + 1);
      })
      .map((e) => e.getAttribute('aria-labelledby')),
  );
  expect(overflow).toEqual([]);
  await expect(page.locator('.hdr')).toBeHidden();
});

test('pitch words the 90-day targets in Malay with the numbers from MEASURED.md', async ({ page, browserName }, info) => {
  await serve(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/pitch?lang=ms');
  const targets = page.getByTestId('pitch-targets').getByRole('listitem');
  const lines = measured.slice(measured.indexOf('<!-- measure-milestones:start -->'), measured.indexOf('<!-- measure-milestones:end -->')).split('\n').filter((l) => l.startsWith('- '));
  await expect(targets).toHaveCount(lines.length);
  for (const [i, line] of lines.entries()) {
    const [, target] = /target (\d+) in 90 days/.exec(line) ?? [];
    await expect(targets.nth(i)).toContainText(`sasaran ${target} dalam 90 hari`);
  }
  await expect(targets.first()).toContainText(text.ms.pitch.numbers.targets.wallets);
  await expect(page.getByTestId('pitch-targets')).not.toContainText('in 90 days');
  await noSideScroll(page, '/pitch ms at 320 px');
  if (shots) await page.getByTestId('pitch-targets').screenshot({ path: join(shots, `pitch-targets-ms-${info.project.name}.png`) });

  // The Malay wording is longer: the printed numbers slide must still keep to its 16:9 frame.
  if (browserName !== 'chromium') return;
  await page.emulateMedia({ media: 'print' });
  const slide = page.getByTestId('slide').filter({ has: page.getByTestId('pitch-targets') });
  const past = await slide.evaluate((e) => {
    const inner = e.getBoundingClientRect().bottom - parseFloat(getComputedStyle(e).paddingBottom);
    return [...e.querySelectorAll('li, p, h2, h3')].filter((x) => x.getBoundingClientRect().bottom > inner + 1).length;
  });
  expect(past).toBe(0);
});
