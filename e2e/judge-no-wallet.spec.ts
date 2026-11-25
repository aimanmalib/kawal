// The judge's path without a wallet: the /judge example opens /tx with its preview already run (once, fields still
// editable), and /swap quotes as the demo wallet, read only, for a listed token and for the refused test token,
// with amounts in whole tokens. WebKit on iPhone 13 and desktop Chromium; no side scroll at 320 px.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mockApi } from './mock-api';

const root = join(import.meta.dirname, '..');
const read = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const text = { en: read('config/i18n/en.json').web, ms: read('config/i18n/ms.json').web };
const gallery = read('config/gallery.json') as { previewFrom: string; swapRefused: string; swapAmount: string };
const mainnet = read('config/mainnet.json') as { attesters: { kawal: string }; kawal: { fixtures: Record<string, string> } };
const refusedToken = mainnet.kawal.fixtures[gallery.swapRefused]!;
const short = (a: string) => a.slice(0, 6) + '…' + a.slice(-4);

const shots = process.env.AUTOPILOT_BUKTI_DIR;
const shot = async (page: Page, name: string, project: string) => {
  if (shots) await page.screenshot({ path: join(shots, `kawal-j4a-${project}-${name}.png`), fullPage: true });
};
async function noSideScroll(page: Page, where: string) {
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const s = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(s.scroll, where).toBeLessThanOrEqual(s.client);
}

test('the /judge example opens /tx with the preview already run, once, and the form still editable', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 720 });
  const seen = await mockApi(page);
  await page.goto('/judge');
  await page.getByRole('link', { name: text.en.judge.preview.open }).click();
  await expect(page).toHaveURL(/\/tx\?.*run=1/);
  await expect(page.getByTestId('preview')).toBeVisible();
  expect(seen.simulate).toHaveLength(1);
  expect(seen.simulate[0]).toMatchObject({ from: mainnet.attesters.kawal });
  await expect(page.locator('#tx-from')).toBeEditable();
  await noSideScroll(page, '/tx example at 320 px');
  await shot(page, 'tx-example', info.project.name);

  // The visitor's own run replaces the example's answer; nothing runs a second time on its own.
  await page.locator('#tx-value').fill('1');
  await page.getByTestId('run').click();
  await expect.poll(() => seen.simulate.length).toBe(2);
  expect(seen.simulate[1]).toMatchObject({ value: '1' });
  await page.reload();
  await expect(page.getByTestId('preview')).toBeVisible();
  expect(seen.simulate).toHaveLength(3);
});

test('a /tx link without run=1 waits for the visitor', async ({ page }) => {
  const seen = await mockApi(page);
  await page.goto('/tx?from=' + mainnet.attesters.kawal + '&value=0');
  await expect(page.getByTestId('run')).toBeVisible();
  await expect(page.getByTestId('preview')).toHaveCount(0);
  expect(seen.simulate).toHaveLength(0);
});

test.describe('/swap without a wallet', () => {
  test('quotes a listed token as the demo wallet, read only, then the refused test token in whole tokens', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await mockApi(page, { swap: true });
    await page.goto('/swap');
    await expect(page.getByTestId('swap-demo')).toContainText(text.en.swap.demoIntro);

    const asked = page.waitForRequest((r) => r.url().includes('/v1/swap/quote'));
    await page.getByTestId('swap-demo-quote').click();
    const body = (await asked).postDataJSON();
    expect(body.from.toLowerCase()).toBe(gallery.previewFrom.toLowerCase());
    await expect(page.getByTestId('swap-expect')).toContainText('0.146536 QUSDC');
    await expect(page.getByTestId('swap-demo-note')).toContainText(short(gallery.previewFrom));
    await expect(page.getByTestId('swap-sign')).toHaveCount(0);
    await expect(page.locator('#swap-amount')).toHaveValue(gallery.swapAmount);
    await expect(page.locator('.swap-preview summary')).toHaveText(text.en.swap.previewDemo);
    await noSideScroll(page, 'demo quote at 320 px');
    await shot(page, 'swap-demo', info.project.name);

    const refused = page.waitForRequest((r) => r.url().includes('/v1/swap/quote'));
    await page.getByTestId('swap-demo-refused').click();
    expect((await refused).postDataJSON()).toMatchObject({ from: body.from, tokenOut: refusedToken });
    await expect(page.getByTestId('swap-refusal')).toContainText('SellProbeFailed');
    await expect(page.getByTestId('swap-quote')).toContainText('0.145431 TRAP');
    await expect(page.getByTestId('swap-quote')).not.toContainText(text.en.swap.baseUnits);
    await expect(page.locator('#swap-custom')).toHaveValue(refusedToken);
    await expect(page.getByTestId('swap-sign')).toHaveCount(0);
    await noSideScroll(page, 'refused demo quote at 320 px');
    await shot(page, 'swap-demo-refused', info.project.name);
  });

  test('says so plainly when a token does not report its decimals, and reads in Malay', async ({ page }) => {
    await mockApi(page, { swap: true });
    await page.goto('/swap?lang=ms');
    await expect(page.getByTestId('swap-demo-quote')).toHaveText(text.ms.swap.demoQuote);
    await page.locator('#swap-token').selectOption('other');
    await page.locator('#swap-custom').fill('0x00000000000000000000000000000000000d0d0e');
    await page.getByTestId('swap-demo-quote').click();
    await expect(page.getByTestId('swap-quote')).toContainText(text.ms.swap.baseUnits);
    await expect(page.getByTestId('swap-demo-note')).toBeVisible();
  });
});
