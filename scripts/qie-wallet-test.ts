// Kawal with QIE Wallet itself (decision 0066): QIE Wallet's Chrome extension and Kawal Guard loaded unpacked in
// Chromium, with a throwaway wallet imported into QIE Wallet. Writes one screenshot per step to <out> and prints what
// each screen said, as JSON lines, for evidence/qie-wallet.md.
//
// Phases, run one at a time against the same browser profile:
//   import        imports the recovery phrase in $QIE_WALLET_TEST_PHRASE_FILE and sets $QIE_WALLET_TEST_PASSWORD
//   connect       connects QIE Wallet to Kawal's /swap page (QIE Wallet is found through EIP-6963)
//   stake-cancel  stakes 0.01 QIE on the official QIE Dex stake page: Kawal's preview opens, Cancel, QIE Wallet is never asked
//   stake-wallet  the same, then "Continue to wallet": QIE Wallet's own signing screen opens and is cancelled there
//   swap          a guarded swap of 0.01 QIE for QUSDC on Kawal's /swap page, signed in QIE Wallet (spends 0.01 QIE + gas)
// Only the swap phase sends a transaction. The wallet must hold a little QIE and be listed in config/mainnet.json
// kawal.internalWallets, so its use is counted as the project's own. Kawal API calls carry the internal header.
//
// Usage: QIE_WALLET_TEST_PASSWORD=… [QIE_WALLET_TEST_PHRASE_FILE=…] \
//   node scripts/qie-wallet-test.ts <out dir> <unpacked QIE Wallet dir> <profile dir> <phase>
// Build Kawal Guard first: pnpm --filter kawal-sdk run build:guard. Node 22 runs TypeScript directly.
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type BrowserContext, type Page } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [outArg, walletArg, profileArg, phase] = process.argv.slice(2);
if (!outArg || !walletArg || !profileArg || !phase) throw new Error('usage: node scripts/qie-wallet-test.ts <out> <qie wallet dir> <profile> <phase>');
const password = process.env.QIE_WALLET_TEST_PASSWORD;
if (!password) throw new Error('QIE_WALLET_TEST_PASSWORD is required');
const out = resolve(outArg);
mkdirSync(out, { recursive: true });
const limits = JSON.parse(readFileSync(join(root, 'config/limits.json'), 'utf8')) as { stats: { internalHeader: string } };
const guard = join(root, 'packages/sdk/guard/dist');
const KAWAL = 'https://kawal.sasateguh.com';
const STAKE = 'https://www.dex.qie.digital/#/stake';

const log = (step: string, data: Record<string, unknown>) => process.stdout.write(JSON.stringify({ phase, step, at: new Date().toISOString(), ...data }) + '\n');
const text = async (page: Page, n = 400) => (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, n);
const shot = (page: Page, name: string) => page.screenshot({ path: join(out, `${phase}-${name}.png`) });

const ctx: BrowserContext = await chromium.launchPersistentContext(resolve(profileArg), {
  channel: 'chromium',
  locale: 'en-US',
  viewport: { width: 1366, height: 860 },
  args: [`--disable-extensions-except=${guard},${resolve(walletArg)}`, `--load-extension=${guard},${resolve(walletArg)}`],
});
try {
  await ctx.route(`${KAWAL}/**`, (r) => r.continue({ headers: { ...r.request().headers(), [limits.stats.internalHeader]: '1' } }));
  await new Promise((ok) => setTimeout(ok, 3000));
  // QIE Wallet is the extension whose manifest names it; Kawal Guard has no background worker.
  const walletId = ctx.serviceWorkers().map((w) => new URL(w.url())).find((u) => u.protocol === 'chrome-extension:' && u.pathname.endsWith('/background.js'))?.host;
  if (!walletId) throw new Error('QIE Wallet did not start');
  const wallet = await ctx.newPage();
  await wallet.goto(`chrome-extension://${walletId}/popup.html`);
  await wallet.waitForTimeout(3000);

  /** QIE Wallet shows a site's request in its open popup tab (#/approvals); press `button` there. */
  async function walletAnswers(step: string, button: 'Connect' | 'Confirm' | 'Cancel'): Promise<boolean> {
    for (let i = 0; i < 12; i++) {
      await wallet.reload();
      await wallet.waitForTimeout(2000);
      if (wallet.url().includes('/approvals')) {
        log(step, { wallet: await text(wallet, 300) });
        await shot(wallet, step);
        await wallet.getByRole('button', { name: button, exact: true }).click();
        await wallet.waitForTimeout(2500);
        return true;
      }
    }
    log(step, { wallet: 'no request reached QIE Wallet' });
    return false;
  }

  if (phase === 'import') {
    const words = readFileSync(process.env.QIE_WALLET_TEST_PHRASE_FILE ?? '', 'utf8').trim().split(/\s+/);
    await wallet.getByText('Get Started', { exact: true }).click();
    await wallet.getByText('Import existing wallet', { exact: true }).click();
    const boxes = wallet.locator('input'); // the word boxes carry no type attribute
    await boxes.nth(words.length - 1).waitFor();
    for (const [i, w] of words.entries()) await boxes.nth(i).fill(w, { timeout: 5000 }).catch(async (e: Error) => {
      await shot(wallet, 'import-failed');
      throw new Error(`word box ${i + 1}: ${e.message.split('\n')[0]} (${await text(wallet, 200)})`);
    });
    await wallet.getByRole('button', { name: 'Continue' }).click();
    await wallet.locator('input[type=password]').nth(0).fill(password);
    await wallet.locator('input[type=password]').nth(1).fill(password);
    await wallet.getByRole('button', { name: 'Import Wallet' }).click();
    await wallet.waitForTimeout(6000);
    log('imported', { wallet: await text(wallet, 120) });
  } else {
    if (await wallet.locator('input[type=password]').count()) {
      await wallet.locator('input[type=password]').fill(password);
      await wallet.getByRole('button', { name: 'Unlock' }).click();
      await wallet.waitForTimeout(3000);
    }
    log('wallet', { wallet: await text(wallet, 120) });
  }

  if (phase === 'connect') {
    const page = await ctx.newPage();
    await page.goto(`${KAWAL}/swap`, { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    const announced = await page.evaluate(
      () =>
        new Promise<string[]>((done) => {
          const names: string[] = [];
          window.addEventListener('eip6963:announceProvider', (e) => names.push(`${(e as CustomEvent).detail.info.name} (${(e as CustomEvent).detail.info.rdns})`));
          window.dispatchEvent(new Event('eip6963:requestProvider'));
          setTimeout(() => done(names), 500);
        }),
    );
    await page.locator('.hdr').getByRole('button', { name: /^Connect/ }).click();
    await walletAnswers('connect-request', 'Connect');
    await page.waitForTimeout(3000);
    log('connected', { announced, header: await page.locator('.hdr .wallet').innerText().catch(() => '') });
    await shot(page, 'kawal-connected');
  }

  if (phase === 'stake-cancel' || phase === 'stake-wallet') {
    const page = await ctx.newPage();
    await page.goto(STAKE, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForTimeout(8000);
    const connect = page.getByText('Connect Wallet', { exact: true }).first();
    if (await connect.isVisible().catch(() => false)) {
      await connect.click();
      await page.getByText('MetaMask', { exact: true }).first().click(); // QIE Wallet answers as the browser's injected wallet
      await walletAnswers('dex-connect-request', 'Connect');
      await page.waitForTimeout(4000);
    }
    await page.locator('input').first().fill('0.01');
    await page.waitForTimeout(1500);
    const pressed = Date.now();
    await page.getByRole('button', { name: 'Stake', exact: true }).first().click();
    const dialog = page.locator('kawal-preview');
    await dialog.getByRole('button', { name: 'Continue to wallet' }).waitFor({ timeout: 75_000 });
    const preview = (await page.evaluate(() => document.querySelector('kawal-preview')?.shadowRoot?.querySelector('.box')?.textContent ?? '')).replace(/\s+/g, ' ');
    await wallet.reload();
    await wallet.waitForTimeout(2000);
    log('preview', { seconds: Math.round((Date.now() - pressed) / 1000), preview: preview.slice(0, 300), walletAskedDuringPreview: wallet.url().includes('/approvals') });
    await shot(page, 'kawal-preview');
    if (phase === 'stake-cancel') {
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await page.waitForTimeout(4000);
      await wallet.reload();
      await wallet.waitForTimeout(2000);
      log('cancelled', { walletAskedAfterCancel: wallet.url().includes('/approvals') });
    } else {
      await dialog.getByRole('button', { name: 'Continue to wallet' }).click();
      await walletAnswers('wallet-signing-screen', 'Cancel');
      log('cancelled in QIE Wallet', { dapp: await text(page, 120) });
    }
  }

  if (phase === 'swap') {
    const page = await ctx.newPage();
    await page.goto(`${KAWAL}/swap`, { waitUntil: 'load' });
    await page.waitForTimeout(4000);
    const connect = page.locator('.hdr').getByRole('button', { name: /^Connect/ });
    if (await connect.isVisible().catch(() => false)) {
      await connect.click();
      await page.waitForTimeout(4000);
      if (!/0x[0-9a-f]{4}/i.test(await page.locator('.hdr .wallet').innerText().catch(() => ''))) await walletAnswers('connect-request', 'Connect');
    }
    await page.getByLabel(/Amount of QIE/).fill('0.01');
    await page.getByRole('button', { name: /Get guarded quote/ }).click();
    await page.getByTestId('swap-sign').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(3000);
    const agree = page.getByRole('checkbox');
    if (await agree.count()) await agree.first().check(); // the price-gap question, when the quote asks it
    log('quote', { quote: (await text(page, 1600)).slice(400, 1100) });
    await page.getByTestId('swap-sign').click();
    // With Kawal Guard loaded, Guard previews Kawal's own call too before the wallet opens.
    const guardButton = page.locator('kawal-preview').getByRole('button', { name: 'Continue to wallet' });
    if (await guardButton.waitFor({ timeout: 60_000 }).then(() => true, () => false)) {
      await shot(page, 'guard-preview');
      await guardButton.click();
    }
    await walletAnswers('wallet-signing-screen', 'Confirm');
    await page.getByText('Delivered on chain').waitFor({ timeout: 90_000 });
    log('swapped', { result: (await text(page, 2200)).replace(/.*(Transaction 0x[0-9a-f]{64}.*?Difference [^ ]+ [A-Z]+).*/, '$1') });
    await page.getByText('Delivered on chain').scrollIntoViewIfNeeded();
    await shot(page, 'result');
  }
} finally {
  await ctx.close();
}
