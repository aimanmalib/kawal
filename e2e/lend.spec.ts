// /lend against a recorded QIELend borrower: a name in the search box, health and the liquidation price,
// the "if QIE moves" slider crossing into liquidation, Malay text, an idle address, no side scroll at 320 px.
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { mockApi } from './mock-api';

const shots = process.env.AUTOPILOT_BUKTI_DIR;
const shot = async (page: Page, name: string, project: string) => {
  if (shots) await page.screenshot({ path: join(shots, `kawal-p3c-${project}-${name}.png`), fullPage: true });
};
async function noSideScroll(page: Page, where: string) {
  const s = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(s.scroll, where).toBeLessThanOrEqual(s.client);
}

test('a borrower shows health, the liquidation price and the slider', async ({ page }, info) => {
  await mockApi(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/lend');
  await page.locator('#lend-owner').fill('alice.qie');
  await page.locator('#lend-owner').press('Enter');
  await expect(page).toHaveURL(/\/lend\/alice\.qie$/);
  await expect(page.getByTestId('lend-report')).toContainText('alice.qie');
  await expect(page.getByTestId('lend-health')).toHaveText('2.27');
  await expect(page.getByTestId('lend-liq')).toContainText('falls to $0.0679');
  await expect(page.getByTestId('lend-markets').locator('li')).toHaveCount(3);
  await noSideScroll(page, 'report at 320 px');
  await shot(page, 'report', info.project.name);

  const out = page.getByTestId('lend-slider-out');
  await expect(out).toContainText('2.27');
  await expect(out.locator('.lend-level')).toHaveCount(0);
  await expect(page.getByTestId('lend-report').locator('.lend-health .lend-level')).toHaveCount(0);
  // A level is never colour alone: shape icon plus a written label, for caution (1.00–1.25) and danger (< 1).
  await page.getByTestId('lend-slider').fill('-50');
  await expect(out).toContainText('1.13');
  await expect(out).toHaveClass(/tone-caution/);
  await expect(out.getByTestId('lend-level-caution')).toContainText('Under the alert line 1.25');
  await expect(out.getByTestId('lend-level-caution').locator('svg.icon')).toHaveCount(1);
  await page.getByTestId('lend-slider').fill('-60');
  await expect(out).toContainText('0.91');
  await expect(out).toHaveClass(/tone-danger/);
  await expect(out.getByTestId('lend-level-danger')).toContainText('Can be liquidated');
  await expect(out.getByTestId('lend-level-danger').locator('svg.icon')).toHaveCount(1);
  await expect(out.getByTestId('lend-level-caution')).toHaveCount(0);
  await shot(page, 'slider', info.project.name);

  await page.getByRole('button', { name: 'MS' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kesihatan pinjaman');
  await expect(page.getByTestId('lend-liq')).toContainText('jatuh ke $0.0679');
  await page.getByTestId('lend-slider').fill('-60');
  await expect(out.getByTestId('lend-level-danger')).toContainText('Boleh dicairkan');
  await noSideScroll(page, 'Malay at 320 px');
});

test('an idle address and a bad input', async ({ page }) => {
  await mockApi(page);
  await page.goto('/lend/idle.qie');
  await expect(page.getByTestId('lend-none')).toBeVisible();
  await page.locator('#lend-owner').fill('not an address');
  await page.locator('#lend-owner').press('Enter');
  await expect(page.locator('#lend-owner-err')).toBeVisible();
});

test('the health card names its level with an icon and words, not colour alone', async ({ page }, info) => {
  await mockApi(page);
  await page.goto('/lend/thin.qie');
  const card = page.getByTestId('lend-report').locator('.lend-health');
  await expect(card).toHaveClass(/tone-caution/);
  await expect(card.getByTestId('lend-level-caution')).toContainText('Under the alert line 1.25');
  await expect(card.getByTestId('lend-level-caution').locator('svg.icon')).toHaveCount(1);
  await page.goto('/lend/under.qie');
  await expect(card).toHaveClass(/tone-danger/);
  await expect(card.getByTestId('lend-level-danger')).toContainText('Can be liquidated');
  await expect(card.getByTestId('lend-level-danger').locator('svg.icon')).toHaveCount(1);
  await page.setViewportSize({ width: 320, height: 720 });
  await noSideScroll(page, 'danger card at 320 px');
  await shot(page, 'card-danger', info.project.name);
});
