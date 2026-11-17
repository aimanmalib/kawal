// /tx/<hash>: pasting a hash on the home box opens the sent-transaction page; the decoded call, fee, token
// transfer and unlimited approval show, a chain-supplied symbol stays plain text, Malay text, an unknown hash
// says so, and nothing scrolls sideways at 320 px.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mockApi } from './mock-api';

const record = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'tx-record.json'), 'utf8')) as { hash: string };
const shots = process.env.AUTOPILOT_BUKTI_DIR;
const UNKNOWN = '0x' + '00'.repeat(32);

async function noSideScroll(page: Page, where: string) {
  const s = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(s.scroll, where).toBeLessThanOrEqual(s.client);
}

async function serve(page: Page) {
  await mockApi(page);
  await page.route('**/v1/tx/*', (r) => {
    const known = r.request().url().includes(record.hash);
    return r.fulfill({
      status: known ? 200 : 404,
      contentType: 'application/json',
      body: JSON.stringify(known ? record : { error: 'tx_not_found', message: 'QIE mainnet does not know this transaction hash.' }),
    });
  });
}

test('a pasted hash opens the decoded sent transaction', async ({ page }, info) => {
  await serve(page);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await page.locator('#omni').fill(record.hash.toUpperCase().replace('0X', '0x'));
  await page.locator('#omni').press('Enter');
  await expect(page).toHaveURL(new RegExp('/tx/' + record.hash + '$'));
  const r = page.getByTestId('tx-record');
  await expect(r.getByRole('heading', { level: 2 }).first()).toHaveText('This transaction succeeded');
  await expect(r).toContainText('Block 11,958,661');
  await expect(r).toContainText('swapExactETHForTokens(1,');
  await expect(r).toContainText('0.000171 QIE');
  await expect(r).toContainText('5 <b>TKN</b>');
  await expect(r.locator('b')).toHaveCount(0);
  await expect(r).toContainText('allowed an unlimited amount to');
  await expect(r.getByRole('link', { name: "Review this wallet's approvals" })).toHaveAttribute('href', /\/approvals\/0x4ddb/);
  await r.locator('details.calls summary').click();
  await expect(r.locator('.tree li')).toHaveCount(3);
  await expect(r).toContainText('2 more events are not listed.');
  await noSideScroll(page, 'tx record at 320 px');
  if (shots) await page.screenshot({ path: join(shots, `kawal-p5a-${info.project.name}-tx-record.png`), fullPage: true });

  await page.getByRole('button', { name: 'MS' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Transaksi yang dihantar');
  await expect(r).toContainText('Transaksi ini berjaya');
});

test('an unknown hash says the chain does not know it', async ({ page }) => {
  await serve(page);
  await page.goto('/tx/' + UNKNOWN);
  await expect(page.getByRole('alert')).toContainText('does not know this transaction hash');
  await noSideScroll(page, 'unknown hash');
});
