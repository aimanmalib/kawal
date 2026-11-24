// /status and /stats from recorded-shape fixtures: an endpoint without an answer, a feed past the watcher's
// line, the signed QIEDEX/oracle difference, counters with internal traffic explained, swaps before and
// after the router exists, the footer links, Malay text, and no side scroll at 320 px.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mockApi } from './mock-api';

const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', name + '.json'), 'utf8'));
const shots = process.env.AUTOPILOT_BUKTI_DIR;
const shot = async (page: Page, name: string, project: string) => {
  if (shots) await page.screenshot({ path: join(shots, `kawal-p3c2-${project}-${name}.png`), fullPage: true });
};
async function noSideScroll(page: Page, where: string) {
  const s = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(s.scroll, where).toBeLessThanOrEqual(s.client);
}

async function serve(page: Page, stats = fixture('stats')) {
  await mockApi(page);
  await page.route('**/v1/status*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(fixture('status')) }));
  await page.route('**/v1/stats*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(stats) }));
}

test('status shows endpoints, feed ages and the QIEDEX/oracle difference', async ({ page }, info) => {
  await serve(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.locator('.ftr').getByRole('link', { name: 'Network status' }).click();
  await expect(page).toHaveURL(/\/status$/);
  const rpc = page.getByTestId('status-rpc').locator('li');
  await expect(rpc).toHaveCount(2);
  await expect(rpc.nth(0)).toContainText('Block 11,920,000');
  await expect(rpc.nth(0)).toContainText('412 ms');
  await expect(rpc.nth(1)).toContainText('No answer');
  const feeds = page.getByTestId('status-feeds').locator('li');
  await expect(feeds.nth(0)).toContainText('Updated 30 min ago');
  await expect(feeds.nth(0).locator('.tag')).toHaveCount(0);
  await expect(feeds.nth(1)).toContainText('Updated 1 d ago');
  await expect(feeds.nth(1).locator('.tag')).toHaveText('older than 12 h');
  await expect(feeds.nth(2)).toContainText('Could not be read');
  await expect(page.getByTestId('status-diff')).toHaveText('−5.06%');
  await expect(page.getByTestId('status-when')).toContainText('every 30 s');
  await noSideScroll(page, 'status at 320 px');
  await shot(page, 'status', info.project.name);

  await page.getByRole('button', { name: 'MS' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Status rangkaian');
  await expect(rpc.nth(1)).toContainText('Tiada jawapan');
  await noSideScroll(page, 'status in Malay');
});

test('stats shows counters, the router state and what is left out', async ({ page }, info) => {
  await serve(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/stats');
  await expect(page.getByTestId('stats-since')).toContainText('Counting since');
  const counters = page.getByTestId('stats-counters').locator('> div');
  await expect(counters).toHaveCount(8);
  await expect(counters.first()).toContainText('Transaction previews');
  await expect(counters.first().locator('dd')).toHaveText('12');
  await expect(page.getByTestId('stats-swaps')).toContainText('not on QIE mainnet yet');
  await expect(page.getByTestId('stats-daily').locator('li')).toHaveCount(2);
  await expect(page.getByTestId('stats-daily').locator('li').nth(1)).toContainText('15');
  await expect(page.locator('.stats-wallets li')).toHaveCount(2);
  const left = page.getByTestId('stats-not-counted').locator('li');
  await expect(left).toHaveCount(2);
  await expect(left.first()).toContainText('Transaction previews');
  await expect(left.first()).toContainText('Our own test runs');
  await expect(left.nth(1)).toContainText('An outside review session');
  await noSideScroll(page, 'stats at 320 px');
  await shot(page, 'stats', info.project.name);
});

test('stats counts guarded swaps once the router is on mainnet', async ({ page }) => {
  await serve(page, { ...fixture('stats'), swaps: { deployed: true, swaps: 4, wallets: 3, internalSwaps: 2, toBlock: 11920000 } });
  await page.goto('/stats');
  const swaps = page.getByTestId('stats-swaps').locator('dd');
  await expect(swaps).toHaveText(['4', '3', '2']);
});
