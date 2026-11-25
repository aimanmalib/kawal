// The four ways into /judge (A watch, B check without a wallet, C try it, D read the code) in English and Malay,
// each link where config/judge.json sends it, and the QIE Oracle panel: the check quoted from KawalRouter's source,
// the feeds from config/mainnet.json, the mainnet buy where it ran and the facts from docs/MEASURED.md. The home
// page's oracle sentence lands on that panel. Live Content-Security-Policy, no console error, no side scroll at 320 px.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { enforceCsp, type Csp } from './csp';
import { mockApi } from './mock-api';

const root = join(import.meta.dirname, '..');
const read = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const text = { en: read('config/i18n/en.json').web, ms: read('config/i18n/ms.json').web };
type PathCfg = { id: string; letter: string; links: { id: string; href: string }[] };
const judge = read('config/judge.json') as { repo: string; paths: PathCfg[] };
const mainnet = read('config/mainnet.json') as {
  explorer: { url: string };
  oracle: { feeds: Record<string, string>; tokenFeeds: Record<string, string> };
  kawal: { router: string; evidence: { guarded: string } };
};
const measured = readFileSync(join(root, 'docs/MEASURED.md'), 'utf8');
const oracleFacts = /<!-- measure-oracle:start -->([\s\S]*?)<!-- measure-oracle:end -->/.exec(measured)![1]!
  .split('\n')
  .filter((l) => l.startsWith('- '));
const shots = process.env.AUTOPILOT_BUKTI_DIR;

async function serve(page: Page): Promise<Csp> {
  // Answered as the live site answers (swap open), so any console error left is the page's own.
  await mockApi(page, { swap: true });
  await page.route('**/v1/status*', (r) => r.fulfill({ contentType: 'application/json', body: readFileSync(join(root, 'e2e/fixtures/status.json'), 'utf8') }));
  await page.route('**/v1/stats*', (r) => r.fulfill({ contentType: 'application/json', body: readFileSync(join(root, 'e2e/fixtures/stats.json'), 'utf8') }));
  return enforceCsp(page);
}

async function noSideScroll(page: Page, where: string) {
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const s = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(s.scroll, where).toBeLessThanOrEqual(s.client);
}

test('four ways in, A to D, each link where config sends it, in English and Malay', async ({ page }, info) => {
  const csp = await serve(page);
  await page.setViewportSize({ width: 320, height: 720 });
  for (const lang of ['en', 'ms'] as const) {
    await page.goto(lang === 'en' ? '/judge' : '/judge?lang=ms');
    const t = text[lang].judge.paths;
    await expect(page.getByTestId('judge-paths').getByRole('heading', { level: 2 })).toHaveText(t.title);
    for (const p of judge.paths) {
      const box = page.getByTestId('judge-path-' + p.id);
      await expect(box.locator('.path-letter')).toHaveText(p.letter);
      await expect(box.getByRole('heading', { level: 3 })).toHaveText(`${p.letter}. ${t[p.id].name}`);
      await expect(box.getByRole('link')).toHaveCount(p.links.length);
      for (const l of p.links) {
        const href = await box.getByRole('link', { name: t[p.id][l.id], exact: true }).getAttribute('href');
        if (l.href.startsWith('repo:')) expect(href).toBe(judge.repo + l.href.slice(5));
        else if (l.href.startsWith('example:')) expect(href).toMatch(/^\/tx\?.*run=1/);
        else expect(href).toBe(l.href);
      }
    }
    await noSideScroll(page, `/judge ${lang} at 320 px`);
  }
  // The paths come before the numbered steps, so a judge sees them first.
  const pathsTop = await page.getByTestId('judge-paths').evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const tocTop = await page.locator('.judge-toc').evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  expect(pathsTop).toBeLessThan(tocTop);
  if (shots) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await csp.quietly(() => page.screenshot({ path: join(shots, `kawal-j4b-paths-ms-${info.project.name}.png`) }));
  }

  // C: the swap link opens the swap page inside the app; an anchor link moves to its step.
  await page.goto('/judge');
  await page.getByTestId('judge-path-try').getByRole('link', { name: text.en.judge.paths.try.swap }).click();
  await expect(page).toHaveURL(/\/swap$/);
  await page.goto('/judge');
  await page.getByTestId('judge-path-code').getByRole('link', { name: text.en.judge.paths.code.oracle }).click();
  await expect(page).toHaveURL(/\/judge#oracle$/);
  await expect(page.locator('#oracle')).toBeInViewport();
  expect(csp.problems).toEqual([]);
});

test('on a wide screen the paths sit two by two and a shorter one keeps its spacing', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/judge');
  await expect(page.locator('.path-body')).toHaveCount(judge.paths.length);
  // From the top of a path's name to the top of its text is the same in every path, whatever the height of its
  // neighbour (a stretched grid grows the name's own box, so its bottom edge would not show it).
  const gaps = await page.locator('.path-body').evaluateAll((els) =>
    els.map((el) => {
      const h = el.querySelector('h3')!.getBoundingClientRect();
      const p = el.querySelector('p')!.getBoundingClientRect();
      return Math.round(p.top - h.top);
    }),
  );
  expect(new Set(gaps).size, `gaps ${gaps.join(', ')}`).toBe(1);
  const tops = await page.locator('.path').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(tops[0]).toBe(tops[1]);
});

test('the oracle panel quotes the router source, its feeds, the buy where the check ran and the measured facts', async ({ page }, info) => {
  const csp = await serve(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await page.getByRole('link', { name: text.en.home.proof.oracleLink }).click();
  await expect(page).toHaveURL(/\/judge#oracle$/);
  const step = page.locator('#oracle');
  await expect(step).toBeInViewport();
  await expect(step.getByRole('heading', { level: 2 })).toContainText(text.en.judge.oracle.title);

  const src = page.getByTestId('judge-oracle-source');
  await expect(src.locator('pre')).toContainText('function _checkOracle(');
  await expect(src.locator('pre')).toContainText('revert OracleDeviation');
  await expect(src.getByRole('link', { name: text.en.judge.oracle.verified })).toHaveAttribute(
    'href',
    `${mainnet.explorer.url}/address/${mainnet.kawal.router}?tab=contract`,
  );
  await expect(src.getByRole('link', { name: text.en.judge.oracle.repo })).toHaveAttribute(
    'href',
    new RegExp(`^${judge.repo}/blob/main/contracts/src/KawalRouter\\.sol#L\\d+-L\\d+$`),
  );

  const feeds = page.getByTestId('judge-oracle-feeds');
  for (const feed of Object.values(mainnet.oracle.tokenFeeds)) {
    const a = mainnet.oracle.feeds[feed]!;
    await expect(feeds.getByRole('link', { name: a })).toHaveAttribute('href', `${mainnet.explorer.url}/address/${a}`);
  }
  const tx = mainnet.kawal.evidence.guarded;
  await expect(feeds.getByRole('link', { name: tx })).toHaveAttribute('href', `${mainnet.explorer.url}/tx/${tx}`);

  expect(oracleFacts.length).toBeGreaterThan(0);
  for (const f of oracleFacts) await expect(step.locator('.judge-facts')).toContainText(f.slice(2).replace(/`/g, ''));
  await noSideScroll(page, '/judge oracle at 320 px');
  if (shots) {
    await step.scrollIntoViewIfNeeded();
    await csp.quietly(() => step.screenshot({ path: join(shots, `kawal-j4b-oracle-${info.project.name}.png`) }));
  }
  expect(csp.problems).toEqual([]);
});
