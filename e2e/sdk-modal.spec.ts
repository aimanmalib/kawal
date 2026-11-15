// kawal-sdk's wrapProvider dialog in real browsers: the SDK source is bundled on the fly and loaded
// into a blank "dApp" page with a fake wallet and a fake Kawal API. Checks the danger path (focus on
// Cancel, 4001 rejection, a hostile token symbol shown as text), Malay text + Continue, the
// fail-open notice, and no side scroll at 320 px.
import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const sdkDir = join(import.meta.dirname, '..', 'packages', 'sdk');
const { buildSync } = createRequire(join(sdkDir, 'package.json'))('esbuild') as typeof import('esbuild');
const bundle = buildSync({ entryPoints: [join(sdkDir, 'src', 'index.ts')], bundle: true, format: 'iife', globalName: 'KawalSDK', write: false, logLevel: 'silent' })
  .outputFiles[0]!.text;

const FROM = '0x00000000000000000000000000000000000000a1';
const HOSTILE = '<img src=x onerror="window.pwned=1">';
const preview = {
  mode: 'fork', chainId: 1990, block: 11915285, from: FROM, to: '0x00000000000000000000000000000000000000b2',
  success: true, revertReason: null,
  native: [{ address: FROM, delta: '-1500000000000000000' }],
  tokens: [{ token: '0x00000000000000000000000000000000000000b2', symbol: HOSTILE, decimals: 18, delta: '123456789000000000000000' }],
  approvals: [{ token: '0x00000000000000000000000000000000000000b2', spender: '0x00000000000000000000000000000000000000c3', unlimited: true, approved: true }],
  warnings: [
    { id: 'R01', level: 'danger', subject: null, title: 'Unlimited approval to a contract with no verified source', detail: 'The spender can move every token of this kind from your address, now and later.' },
    { id: 'R09', level: 'caution', subject: null, title: 'Token takes a transfer tax', detail: 'You receive 4.2% less than the pool sends.' },
  ],
};

declare global {
  interface Window {
    KawalSDK: typeof import('../packages/sdk/src/index');
    sent: Promise<unknown>;
    pwned?: number;
  }
}

async function dapp(page: Page, answer: 'preview' | 'down', lang: string) {
  await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><h1>Example dApp</h1></body></html>');
  await page.addScriptTag({ content: bundle });
  await page.evaluate(
    ({ answer, preview, lang }) => {
      const wallet = { request: async ({ method }: { method: string }) => (method === 'eth_chainId' ? '0x7c6' : method === 'eth_accounts' ? [preview.from] : '0xhash') };
      const fetch = (async () => (answer === 'down' ? Promise.reject(new Error('offline')) : new Response(JSON.stringify(preview), { status: 200 }))) as typeof window.fetch;
      const provider = window.KawalSDK.wrapProvider(wallet, { fetch, lang });
      window.sent = provider.request({ method: 'eth_sendTransaction', params: [{ from: preview.from, to: preview.to, data: '0x' }] }).then(
        (v) => v,
        (e: { code?: number }) => `rejected ${e.code}`,
      );
    },
    { answer, preview, lang },
  );
}

async function fits(page: Page) {
  const s = await page.evaluate(() => {
    const box = document.querySelector('kawal-preview')!.shadowRoot!.querySelector('.box, .notice') as HTMLElement;
    return { scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth, boxScroll: box.scrollWidth, boxClient: box.clientWidth };
  });
  expect(s.scroll).toBeLessThanOrEqual(s.client);
  expect(s.boxScroll).toBeLessThanOrEqual(s.boxClient);
}

const shots = process.env.AUTOPILOT_BUKTI_DIR;

test('a dangerous preview opens on Cancel, shows hostile names as text and rejects with 4001', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await dapp(page, 'preview', 'en');
  const dialog = page.getByRole('dialog', { name: 'Before you sign' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Preview at block 11915285: this transaction should succeed.');
  await expect(dialog).toContainText('−1.5 QIE');
  await expect(dialog).toContainText(`+123456.789 ${HOSTILE}`);
  await expect(dialog).toContainText('Danger: Unlimited approval');
  await expect(dialog).toContainText('Caution: Token takes a transfer tax');
  expect(await dialog.locator('img').count()).toBe(0);
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await fits(page);
  if (shots) await page.screenshot({ path: join(shots, `kawal-p3d-${info.project.name}-sdk-dialog.png`) });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await page.evaluate(() => window.sent)).toBe('rejected 4001');
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
  await expect(page.locator('kawal-preview')).toHaveCount(0);
});

test('Malay text, and Continue hands the request to the wallet', async ({ page }) => {
  await dapp(page, 'preview', 'ms-MY');
  const dialog = page.getByRole('dialog', { name: 'Sebelum anda menandatangani' });
  await expect(dialog).toContainText('Bahaya: Unlimited approval');
  await dialog.getByRole('button', { name: 'Teruskan ke dompet' }).click();
  expect(await page.evaluate(() => window.sent)).toBe('0xhash');
});

test('fail-open: with Kawal unreachable the transaction continues behind a notice', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await dapp(page, 'down', 'en');
  expect(await page.evaluate(() => window.sent)).toBe('0xhash');
  await expect(page.getByRole('status')).toContainText('Kawal preview unavailable (network)');
  await fits(page);
  if (shots) await page.screenshot({ path: join(shots, `kawal-p3d-${info.project.name}-sdk-notice.png`) });
});
