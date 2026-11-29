// /swap (beta) against mocked API answers and a fake wallet: closed until the router exists, then the guarded
// buy with the oracle acknowledgement, the R16 freshness check, preview against actual, and a refused buy.
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { fakeWalletScript, mockApi, STALE, TRAP } from './mock-api';

const shots = process.env.AUTOPILOT_BUKTI_DIR;
const shot = async (page: Page, name: string, project: string) => {
  if (shots) await page.screenshot({ path: join(shots, `kawal-p2e-${project}-${name}.png`), fullPage: true });
};
async function noSideScroll(page: Page, where: string) {
  const s = await page.evaluate(() => {
    const client = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > client + 0.5);
    return { scroll: document.documentElement.scrollWidth, client, wide: wide.slice(-3).map((e) => e.tagName + '.' + e.className) };
  });
  expect(s.scroll, `${where}: ${s.wide.join(' ')}`).toBeLessThanOrEqual(s.client);
}
const setWindow = (page: Page, key: string, value: string) => page.evaluate(([k, v]) => ((window as unknown as Record<string, string>)[k!] = v!), [key, value]);

test('stays closed and out of the menu while the router is not on mainnet', async ({ page }) => {
  await mockApi(page);
  await page.goto('/swap');
  await expect(page.getByTestId('swap-closed')).toBeVisible();
  const menu = page.getByRole('button', { name: 'Menu' });
  if (await menu.isVisible()) await menu.click();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Tokens' })).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Swap' })).toHaveCount(0);
});

test.describe('open', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(fakeWalletScript);
    await mockApi(page, { swap: true });
  });

  test('a guarded buy: acknowledgement, stale quote refreshed, then preview against actual', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('navigation').getByRole('link', { name: 'Swap' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Guarded swap');
    await page.getByRole('button', { name: 'Connect', exact: true }).last().click();
    await page.locator('#swap-amount').fill('1');
    await page.getByTestId('swap-quote-btn').click();
    await expect(page.getByTestId('swap-expect')).toContainText('0.146536 QUSDC');
    await expect(page.getByTestId('swap-quote')).toContainText('5.93%');
    await expect(page.getByTestId('swap-sign')).toBeDisabled();
    await page.getByTestId('swap-ack').check();
    await noSideScroll(page, 'quote at 320 px');
    await shot(page, 'quote', info.project.name);

    await setWindow(page, '__block', '0x6a'); // 106: six blocks after the quote
    await page.getByTestId('swap-sign').click();
    await expect(page.getByRole('status').filter({ hasText: '6 blocks old' })).toBeVisible();
    await setWindow(page, '__block', '0x64');
    await page.getByRole('button', { name: 'Refresh quote' }).click();
    await page.getByTestId('swap-ack').check();
    await page.getByTestId('swap-sign').click();
    const outcome = page.getByTestId('swap-outcome');
    await expect(outcome).toBeVisible({ timeout: 15_000 });
    await expect(outcome).toContainText('0.146536 QUSDC');
    await expect(outcome).toContainText('0.1466 QUSDC');
    const sent = await page.evaluate(() => (window as unknown as { __sent: { to: string; gas: string } }).__sent);
    expect(sent).toMatchObject({ to: '0x00000000000000000000000000000000000a11ce', gas: '0xc3500' });
    await noSideScroll(page, 'outcome at 320 px');
    await shot(page, 'outcome', info.project.name);
  });

  test('the header shows every nav link at 1280 px, connected, in both languages', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/swap');
    await page.getByRole('button', { name: 'Connect', exact: true }).last().click();
    const nav = page.getByRole('navigation').first();
    await expect(nav.getByRole('link', { name: 'Swap' })).toBeVisible();
    for (const lang of ['EN', 'MS']) {
      await page.locator('.lang').getByRole('button', { name: lang, exact: true }).click();
      const fit = await nav.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
      expect(fit.scroll, `nav row scrolls in ${lang}`).toBeLessThanOrEqual(fit.client);
    }
  });

  test('on a narrow screen the menu lists the Swap link once it appears', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto('/swap');
    await page.getByRole('button', { name: 'Menu' }).click();
    const link = page.getByRole('navigation').getByRole('link', { name: 'Swap' });
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 320 && box.y + box.height <= 720).toBe(true);
  });

  test('a refused buy says so before signing and after the receipt', async ({ page }, info) => {
    await page.goto('/swap');
    await page.getByRole('button', { name: 'Connect', exact: true }).last().click();
    await page.locator('#swap-token').selectOption('other');
    await page.locator('#swap-custom').fill(TRAP);
    await page.locator('#swap-amount').fill('0.1');
    await page.getByTestId('swap-quote-btn').click();
    await expect(page.getByTestId('swap-refusal')).toContainText('SellProbeFailed');
    await setWindow(page, '__receiptStatus', '0x0');
    await page.getByTestId('swap-sign').click();
    await expect(page.getByTestId('swap-failed')).toBeVisible({ timeout: 15_000 });
    await shot(page, 'refused', info.project.name);
  });

  test('a token with a stale oracle feed is guarded by a trial sale, and the page says why', async ({ page }) => {
    await page.goto('/swap');
    await page.getByRole('button', { name: 'Connect', exact: true }).last().click();
    await page.locator('#swap-token').selectOption('other');
    await page.locator('#swap-custom').fill(STALE);
    await page.locator('#swap-amount').fill('0.1');
    await page.getByTestId('swap-quote-btn').click();
    const note = page.getByTestId('swap-oracle-stale');
    await expect(note).toBeVisible();
    await expect(note).toContainText('27 h ago, more than the 24 h KawalRouter accepts');
    await expect(page.getByTestId('swap-refusal')).toHaveCount(0);
    await expect(page.getByTestId('swap-expect')).toBeVisible();
    await expect(page.getByTestId('swap-quote')).toContainText('Off: the oracle price is too old');
  });

  test('checks the amount against the beta size limit', async ({ page }) => {
    await page.goto('/swap');
    await page.getByRole('button', { name: 'Connect', exact: true }).last().click();
    await page.locator('#swap-amount').fill('2001');
    await page.getByTestId('swap-quote-btn').click();
    await expect(page.locator('#swap-amount-err')).toContainText('at most 2,000');
  });
});
