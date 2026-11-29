import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTRACT, fakeWalletScript, mockApi, WALLET } from './mock-api';

const QUSDC = '0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5';
const shots = process.env.AUTOPILOT_BUKTI_DIR;

async function noSideScroll(page: Page, where: string) {
  const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(sizes.scroll, where).toBeLessThanOrEqual(sizes.client);
}

async function shot(page: Page, name: string, project: string) {
  if (shots) await page.screenshot({ path: join(shots, `kawal-p1e-${project}-${name}.png`), fullPage: true });
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('home routes an address to its token page', async ({ page }, info) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Know what a transaction will do');
  await expect(page.getByTestId('example-approve')).toBeVisible();
  await noSideScroll(page, 'home');
  await shot(page, 'home', info.project.name);
  await page.locator('#omni').fill('hello');
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page.getByRole('status')).toContainText('does not look like an address');
  await page.locator('#omni').fill(QUSDC);
  await page.getByRole('button', { name: 'Check' }).click();
  await expect(page).toHaveURL(new RegExp('/token/' + QUSDC));
  await expect(page.getByTestId('token-report')).toBeVisible();
});

test('the approval example previews with an unlimited-approval warning', async ({ page }, info) => {
  await page.goto('/');
  await page.getByTestId('example-approve').click();
  await expect(page).toHaveURL(/\/tx\?/);
  await expect(page.locator('#tx-to')).toHaveValue(QUSDC);
  await page.getByTestId('run').click();
  const preview = page.getByTestId('preview');
  await expect(preview).toContainText('This transaction would succeed');
  await expect(preview.getByTestId('warnings')).toContainText('Unlimited approval');
  await expect(preview).toContainText('Block 11,908,390');
  await noSideScroll(page, 'tx');
  await preview.locator('summary').click();
  await expect(preview.locator('.tree')).toContainText('approve(address,uint256)');
  await shot(page, 'tx', info.project.name);
});

test('the form names invalid fields instead of sending', async ({ page }) => {
  await page.goto('/tx');
  await page.locator('#tx-from').fill('0x12');
  await page.getByTestId('run').click();
  await expect(page.locator('#tx-from-err')).toContainText('40 hex characters');
  await expect(page.locator('#tx-from')).toBeFocused();
});

test('token names from the chain are shown as text, never as markup', async ({ page }, info) => {
  await page.goto('/token/' + QUSDC);
  const report = page.getByTestId('token-report');
  await expect(report).toContainText('<img src=x onerror=alert(1)>');
  await expect(report).toContainText('Check before buying');
  await expect(report.locator('img')).toHaveCount(0);
  await expect(report).toContainText('12.50%');
  await noSideScroll(page, 'token');
  await shot(page, 'token', info.project.name);
});

test('the board lists tokens with their last verdict', async ({ page }, info) => {
  await page.goto('/tokens');
  await expect(page.getByTestId('board').locator('li')).toHaveCount(4);
  await expect(page.getByTestId('board')).toContainText('Kawal test token');
  await expect(page.getByTestId('board')).toContainText('Not checked yet');
  await expect(page.getByTestId('board').locator('li').nth(1)).toContainText('Sample USD Coin');
  await expect(page.getByTestId('board').locator('li').first()).toContainText('checked 2 h ago');
  await expect(page.getByText('checked again every 6 hours')).toBeVisible();
  await noSideScroll(page, 'tokens');
  await shot(page, 'tokens', info.project.name);
});

test('the language switch changes UI and API text and is remembered', async ({ page }, info) => {
  await page.goto('/tx?from=0x37C08961a8CB8f28b872295C0C6b6466a9676c3c&to=' + QUSDC + '&data=0x');
  await page.getByRole('button', { name: 'MS' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pratonton transaksi');
  await page.getByTestId('run').click();
  await expect(page.getByTestId('warnings')).toContainText('Kelulusan tanpa had');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pratonton transaksi');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ms');
  await shot(page, 'tx-ms', info.project.name);
});

test('a wallet found by EIP-6963 connects and adds QIE mainnet', async ({ page }) => {
  await page.addInitScript(fakeWalletScript);
  await page.goto('/tx');
  const menu = page.getByRole('button', { name: 'Menu' });
  const phone = await menu.isVisible();
  if (phone) await menu.click(); // on a phone the wallet button sits in the menu
  await page.getByTestId('wallet').click();
  await expect(page.getByTestId('wallet')).toContainText('0x4ddb…0030');
  if (phone) await page.keyboard.press('Escape');
  const calls = await page.evaluate(() => (window as unknown as { __walletCalls: { method: string; params?: { chainId: string }[] }[] }).__walletCalls);
  const added = calls.find((c) => c.method === 'wallet_addEthereumChain');
  expect(added?.params?.[0]?.chainId).toBe('0x7c6');
  await page.getByRole('button', { name: 'Use my connected wallet' }).click();
  await expect(page.locator('#tx-from')).toHaveValue('0x4ddb5933824e9b77ad213eacca9f717eda3b0030');
});

test('no page scrolls sideways at 320 px, header included', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ['/', '/tx?data=0x' + 'ab'.repeat(200), '/token/' + QUSDC, '/tokens', '/watch', '/nope']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => window.scrollTo(0, 400));
    await noSideScroll(page, path);
  }
  // The wallet note opens in the menu sheet after scrolling; it must stay inside the screen.
  await page.goto('/tx');
  await page.evaluate(() => window.scrollTo(0, 300));
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByTestId('wallet').click();
  const note = page.locator('.wallet-note');
  await expect(note).toBeVisible();
  const box = await note.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 320).toBe(true);
  await noSideScroll(page, 'wallet note');
});

test('QIE Wallet is listed first with its tag, and the no-wallet note links to it', async ({ page }) => {
  const en = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'config/i18n/en.json'), 'utf8')) as { web: { wallet: Record<string, string> } };
  const mainnet = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'config/mainnet.json'), 'utf8')) as { qieWallet: { name: string; rdns: string; url: string } };
  await page.addInitScript((qie) => {
    const provider = { request: async () => null };
    const announce = (name: string, rdns: string) =>
      window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: name, name, icon: '', rdns }, provider }) }));
    window.addEventListener('eip6963:requestProvider', () => {
      announce('Other Wallet', 'other.wallet');
      announce(qie.name, qie.rdns);
    });
  }, mainnet.qieWallet);
  await page.goto('/tx');
  const menu = page.getByRole('button', { name: 'Menu' });
  if (await menu.isVisible()) await menu.click();
  await page.getByTestId('wallet').click();
  const options = page.locator('.wallet-pick button.btn-quiet');
  await expect(options).toHaveCount(2);
  await expect(options.first()).toContainText(mainnet.qieWallet.name);
  await expect(options.first().locator('.wallet-tag')).toHaveText(en.web.wallet.qie!);
  await expect(options.nth(1)).toContainText('Other Wallet');
  await expect(options.nth(1).locator('.wallet-tag')).toHaveCount(0);

  const bare = await page.context().newPage();
  await mockApi(bare);
  await bare.goto('/tx');
  const bareMenu = bare.getByRole('button', { name: 'Menu' });
  if (await bareMenu.isVisible()) await bareMenu.click();
  await bare.getByTestId('wallet').click();
  const get = bare.locator('.wallet-note a');
  await expect(get).toHaveText(en.web.wallet.get!.replace('{wallet}', mainnet.qieWallet.name));
  await expect(get).toHaveAttribute('href', mainnet.qieWallet.url);
});

test('a wallet address on the token page says it is a wallet and links to what Kawal shows for one', async ({ page }) => {
  const en = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'config/i18n/en.json'), 'utf8')) as { web: { token: { wallet: Record<string, string> } } };
  let tokenCalls = 0;
  page.on('request', (r) => { if (r.url().includes('/v1/token/')) tokenCalls++; });
  await page.goto('/token/' + WALLET);
  const note = page.getByTestId('token-wallet');
  await expect(note).toBeVisible();
  await expect(note.getByRole('heading', { level: 1 })).toHaveText(en.web.token.wallet.title!);
  await expect(note.getByRole('link', { name: en.web.token.wallet.approvals! })).toHaveAttribute('href', '/approvals/' + WALLET);
  await expect(note.getByRole('link', { name: en.web.token.wallet.lend! })).toHaveAttribute('href', '/lend/' + WALLET);
  await expect(page.getByTestId('token-report')).toHaveCount(0);
  expect(tokenCalls).toBe(0);
  await noSideScroll(page, 'wallet note');
});

test('a contract that is not a token gets a note, not a verdict', async ({ page }) => {
  const en = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'config/i18n/en.json'), 'utf8')) as { web: { token: { contract: Record<string, string> } } };
  await page.goto('/token/' + CONTRACT);
  const note = page.getByTestId('token-contract');
  await expect(note).toBeVisible();
  await expect(note.getByRole('heading', { level: 1 })).toHaveText(en.web.token.contract.title!);
  await expect(note.getByRole('link', { name: en.web.token.contract.preview! })).toHaveAttribute('href', '/tx');
  await expect(page.getByTestId('token-report')).toHaveCount(0);
});

