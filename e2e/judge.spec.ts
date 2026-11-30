// /judge from fixtures: the footer links, ten numbered steps with the live eth_simulateV1 answer and
// the command to repeat it, contract and transaction rows that say "not deployed yet" while config has no
// address and link the explorer once it has one, facts quoted from docs/MEASURED.md, both rubrics, Malay text, and no side
// scroll at 320 px after scrolling. /pitch is covered by pitch.spec.ts.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mockApi } from './mock-api';

const root = join(import.meta.dirname, '..');
const read = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const text = { en: read('config/i18n/en.json').web, ms: read('config/i18n/ms.json').web };
const judge = read('config/judge.json') as { rubrics: { id: string; criteria: unknown[] }[]};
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

  const { router, attest, lens, plans, evidence } = mainnet.kawal;
  for (const [testId, values, kind] of [
    ['judge-contracts', [router, attest, lens, plans], 'address'],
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
