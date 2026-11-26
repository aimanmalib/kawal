// /approvals against mocked API answers and a fake wallet: a name from the home box, R01–R04 shown per
// approval, token text kept as text, the revoke previewed through /v1/simulate before the owner signs,
// a wallet that is not the owner, an empty and an unregistered name, and no side scroll at 320 px.
import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { fakeWalletScript, mockApi, NAMED_OWNER } from './mock-api';

const shots = process.env.AUTOPILOT_BUKTI_DIR;
const shot = async (page: Page, name: string, project: string) => {
  if (shots) await page.screenshot({ path: join(shots, `kawal-p3a-${project}-${name}.png`), fullPage: true });
};
async function noSideScroll(page: Page, where: string) {
  const s = await page.evaluate(() => {
    const client = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > client + 0.5);
    return { scroll: document.documentElement.scrollWidth, client, wide: wide.slice(-3).map((e) => e.tagName + '.' + e.className) };
  });
  expect(s.scroll, `${where}: ${s.wide.join(' ')}`).toBeLessThanOrEqual(s.client);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(fakeWalletScript);
});

test('a name from the home box lists approvals, previews a revoke and lets the owner sign it', async ({ page }, info) => {
  const seen = await mockApi(page);
  let dialogs = 0;
  page.on('dialog', (d) => {
    dialogs++;
    void d.dismiss();
  });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  await page.locator('#omni').fill('Alice.qie');
  await page.locator('#omni').press('Enter');
  await expect(page).toHaveURL(/\/approvals\/alice\.qie$/);
  const report = page.getByTestId('approvals-report');
  await expect(report).toContainText('alice.qie');
  await expect(page.getByTestId('approvals-owner')).toHaveText(NAMED_OWNER);
  const rows = page.getByTestId('approval');
  await expect(rows).toHaveCount(2);
  // The hostile symbol is shown as text, never as markup.
  await expect(rows.first()).toContainText('<img src=x onerror=alert(1)>');
  await expect(rows.first().getByTestId('approval-amount')).toHaveText('Unlimited');
  await expect(rows.first().locator('.warning')).toHaveCount(2);
  await expect(rows.nth(1).getByTestId('approval-amount')).toHaveText('5');
  await expect(page.getByText('7 earlier approvals are already back to zero.')).toBeVisible();
  await noSideScroll(page, 'list at 320 px');
  await shot(page, 'list', info.project.name);

  await rows.first().getByTestId('revoke-preview').click();
  await expect(rows.first().getByTestId('revoke-result')).toBeVisible();
  expect(seen.simulate.at(-1)).toMatchObject({ from: NAMED_OWNER, to: '0x00000000000000000000000000000000000000a0', data: expect.stringMatching(/^0x095ea7b3/) });
  await expect(rows.first()).toContainText('Connect the wallet that owns this address');

  await rows.first().getByTestId('revoke-connect').click();
  await rows.first().getByTestId('revoke-sign').click();
  await expect(rows.first().getByTestId('revoke-done')).toContainText('Revoke confirmed', { timeout: 15_000 });
  const sent = await page.evaluate(() => (window as unknown as { __sent: Record<string, string> }).__sent);
  expect(sent).toMatchObject({ from: NAMED_OWNER, to: '0x00000000000000000000000000000000000000a0' });
  expect(sent.data).toMatch(/^0x095ea7b3/);
  await noSideScroll(page, 'after revoke at 320 px');
  await shot(page, 'revoked', info.project.name);
  expect(dialogs).toBe(0);
});

test('a wallet that is not the owner cannot sign; Malay wording; empty and unknown names', async ({ page }, info) => {
  await mockApi(page);
  await page.goto('/approvals/0x00000000000000000000000000000000000000aa');
  // On a phone the header's wallet button sits in the menu.
  const menu = page.getByRole('button', { name: 'Menu' });
  const phone = await menu.isVisible();
  if (phone) await menu.click();
  await page.getByRole('button', { name: 'Connect', exact: true }).last().click();
  if (phone) await page.keyboard.press('Escape');
  const row = page.getByTestId('approval').first();
  await row.getByTestId('revoke-preview').click();
  await expect(row.getByTestId('revoke-result')).toBeVisible();
  await expect(row.getByTestId('revoke-sign')).toHaveCount(0);
  await expect(row).toContainText('not this address');

  await page.getByRole('button', { name: 'MS' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kelulusan');

  await page.goto('/approvals');
  await page.locator('#approvals-owner').fill('empty.qie');
  await page.locator('#approvals-owner').press('Enter');
  await expect(page.getByTestId('approvals-none')).toBeVisible();
  await page.locator('#approvals-owner').fill('nobody.qie');
  await page.locator('#approvals-owner').press('Enter');
  await expect(page.getByRole('alert')).toContainText('nobody.qie');
  await page.locator('#approvals-owner').fill('hello');
  await page.locator('#approvals-owner').press('Enter');
  await expect(page.locator('#approvals-owner-err')).toBeVisible();
  await shot(page, 'states', info.project.name);
});
