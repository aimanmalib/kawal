// Kawal Guard on a dApp it has never heard of: the extension's page script wraps the wallet the page finds (through
// EIP-6963 and through window.ethereum), so a transaction on QIE opens Kawal's preview first. Cancel gives the dApp
// the usual "user rejected" error (4001) and the wallet is never asked; "Continue to wallet" sends it to the wallet.
// A wallet on another chain is left alone. The dApp page and the Kawal API are answered by routes.
import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const extension = join(root, 'packages/sdk/guard/dist');
const sdkText = {
  en: JSON.parse(readFileSync(join(root, 'packages/sdk/src/i18n/en.json'), 'utf8')) as Record<string, string>,
  ms: JSON.parse(readFileSync(join(root, 'packages/sdk/src/i18n/ms.json'), 'utf8')) as Record<string, string>,
};
// Real answers of the live API (POST /v1/simulate, internal header) to the dApp's transaction below, in each language.
const previews = {
  en: readFileSync(join(import.meta.dirname, 'fixtures/simulate-en.json'), 'utf8'),
  ms: readFileSync(join(import.meta.dirname, 'fixtures/simulate-ms.json'), 'utf8'),
};
const warningTitles = (lang: 'en' | 'ms') => (JSON.parse(previews[lang]) as { warnings: { title: string }[] }).warnings.map((w) => w.title);
const shots = process.env.AUTOPILOT_BUKTI_DIR;
const DAPP = 'https://dapp.example/';

// A dApp written without Kawal: it finds a wallet by EIP-6963 (or window.ethereum) and asks it to send.
// Its transaction: an unlimited QUSDC approval to a plain wallet (0x1111…), the case the recorded previews answer.
const dappHtml = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Some QIE dApp</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f1ec;font:16px/1.5 system-ui,sans-serif;color:#222}
main{background:#fff;border:1px solid #ddd;border-radius:14px;padding:28px 32px;max-width:420px}h1{font-size:22px;margin:0 0 6px}
p{margin:0 0 18px;color:#555}button{font:inherit;padding:10px 16px;border-radius:10px;border:1px solid #bbb;background:#fff;margin:0 8px 8px 0;cursor:pointer}
#send{background:#222;color:#fff;border-color:#222}pre{margin:8px 0 0;color:#555}</style></head>
<body><main><h1>Some QIE dApp</h1><p>Approve QUSDC so this app can trade it for you.</p>
<button id="send">Approve QUSDC</button><button id="send-legacy">Approve via window.ethereum</button><pre id="out"></pre></main>
<script>
  let found = null;
  window.addEventListener('eip6963:announceProvider', (e) => { found = e.detail.provider; document.title = 'found ' + e.detail.info.name; });
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  const tx = { from: '0x4ddb5933824e9b77ad213eacca9f717eda3b0030', to: '${(JSON.parse(previews.en) as { to: string }).to}',
    data: '0x095ea7b3' + '1111111111111111111111111111111111111111'.padStart(64, '0') + 'f'.repeat(64) };
  async function send(p) {
    const out = document.getElementById('out');
    try { out.textContent = 'sent ' + await p.request({ method: 'eth_sendTransaction', params: [tx] }); }
    catch (err) { out.textContent = 'error ' + err.code; }
  }
  document.getElementById('send').onclick = () => send(found);
  document.getElementById('send-legacy').onclick = () => send(window.ethereum);
</script></body></html>`;

// A plain wallet: announces itself, sets window.ethereum, and records what it is asked.
function walletScript(chainId: string) {
  return `(() => {
    window.__walletAsked = [];
    const provider = {
      isTestWallet: true,
      async request({ method }) {
        window.__walletAsked.push(method);
        if (method === 'eth_chainId') return '${chainId}';
        if (method === 'eth_accounts') return ['0x4ddb5933824e9b77ad213eacca9f717eda3b0030'];
        if (method === 'eth_sendTransaction') return '0x' + 'ab'.repeat(32);
        throw new Error('unsupported ' + method);
      },
    };
    window.ethereum = provider;
    const info = { uuid: 'test-wallet', name: 'Test Wallet', icon: 'data:image/svg+xml;base64,PHN2Zy8+', rdns: 'test.wallet' };
    window.addEventListener('eip6963:requestProvider', () =>
      window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) })));
  })();`;
}

const kawalCalls: string[] = [];
const profiles: string[] = [];

/** Chromium with the unpacked extension, in a browser language; the dApp and the Kawal API answered by routes. */
async function launch(locale: string): Promise<BrowserContext> {
  const profile = mkdtempSync(join(tmpdir(), 'kawal-guard-'));
  profiles.push(profile);
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    locale,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    viewport: { width: 1280, height: 800 },
  });
  // `?csp=strict` serves the same page with a Content-Security-Policy that allows no inline styles but lets the page reach
  // the Kawal API, like Kawal's own site.
  const strict = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self'; connect-src 'self' https://kawal.sasateguh.com";
  await ctx.route(DAPP + '**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      headers: route.request().url().includes('csp=strict') ? { 'content-security-policy': strict } : {},
      body: dappHtml,
    }),
  );
  await ctx.route('https://kawal.sasateguh.com/**', (route) => {
    kawalCalls.push(new URL(route.request().url()).pathname);
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' } });
    }
    const lang = new URL(route.request().url()).searchParams.get('lang') ?? 'en';
    const body = lang.toLowerCase().startsWith('ms') ? previews.ms : previews.en;
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body });
  });
  return ctx;
}

let context: BrowserContext;
test.beforeAll(async () => {
  context = await launch('en-US');
});

test.afterAll(async () => {
  await context?.close();
  for (const p of profiles) rmSync(p, { recursive: true, force: true });
});

async function openDapp(chainId: string, ctx: BrowserContext = context): Promise<Page> {
  const page = await ctx.newPage();
  await page.addInitScript(walletScript(chainId));
  await page.goto(DAPP);
  await expect(page).toHaveTitle('found Test Wallet');
  return page;
}

const asked = (page: Page) => page.evaluate(() => (window as unknown as { __walletAsked: string[] }).__walletAsked);

test('the extension is loaded and runs on a page that knows nothing about Kawal', async () => {
  const page = await openDapp('0x7c6');
  expect(await page.evaluate(() => typeof (window as unknown as { ethereum?: unknown }).ethereum)).toBe('object');
  expect(await page.evaluate(() => (window as unknown as { ethereum: { isTestWallet?: boolean } }).ethereum.isTestWallet)).toBe(true);
  await page.close();
});

test('a transaction on QIE opens the preview first; Cancel gives the dApp 4001 and the wallet is never asked to send', async () => {
  const page = await openDapp('0x7c6');
  kawalCalls.length = 0;
  await page.click('#send');
  const dialog = page.locator('kawal-preview');
  await expect(dialog.getByRole('button', { name: sdkText.en.cancel! })).toBeVisible();
  for (const title of warningTitles('en')) await expect(dialog).toContainText(title);
  expect(kawalCalls).toContain('/v1/simulate');
  if (shots) await page.screenshot({ path: join(shots, 'kawal-guard-preview-en.png') });
  await dialog.getByRole('button', { name: sdkText.en.cancel! }).click();
  await expect(page.locator('#out')).toHaveText('error 4001');
  expect(await asked(page)).not.toContain('eth_sendTransaction');
  await page.close();
});

test('the preview keeps its look on a page whose Content-Security-Policy allows no inline styles', async () => {
  const page = await context.newPage();
  await page.addInitScript(walletScript('0x7c6'));
  await page.goto(DAPP + '?csp=strict');
  await expect(page).toHaveTitle('found Test Wallet');
  await page.click('#send');
  const dialog = page.locator('kawal-preview');
  await expect(dialog.getByRole('button', { name: sdkText.en.cancel! })).toBeVisible();
  const look = await page.evaluate(() => {
    const root = document.querySelector('kawal-preview')!.shadowRoot!;
    return { backdrop: getComputedStyle(root.querySelector('.backdrop')!).position, corner: getComputedStyle(root.querySelector('.box')!).borderTopLeftRadius };
  });
  expect(look).toEqual({ backdrop: 'fixed', corner: '12px' });
  await dialog.getByRole('button', { name: sdkText.en.cancel! }).click();
  await expect(page.locator('#out')).toHaveText('error 4001');
  await page.close();
});

test('"Continue to wallet" sends the same request to the wallet, through EIP-6963 and through window.ethereum', async () => {
  const page = await openDapp('0x7c6');
  for (const button of ['#send', '#send-legacy']) {
    await page.click(button);
    const dialog = page.locator('kawal-preview');
    await dialog.getByRole('button', { name: sdkText.en.continue! }).click();
    await expect(page.locator('#out')).toHaveText('sent 0x' + 'ab'.repeat(32));
    await page.evaluate(() => (document.getElementById('out')!.textContent = ''));
  }
  expect((await asked(page)).filter((m) => m === 'eth_sendTransaction')).toHaveLength(2);
  await page.close();
});

test('the preview speaks Malay when the browser does', async () => {
  const malay = await launch('ms-MY');
  const page = await openDapp('0x7c6', malay);
  await page.click('#send');
  const dialog = page.locator('kawal-preview');
  await expect(dialog.getByRole('button', { name: sdkText.ms.cancel! })).toBeVisible();
  for (const title of warningTitles('ms')) await expect(dialog).toContainText(title);
  if (shots) await page.screenshot({ path: join(shots, 'kawal-guard-preview-ms.png') });
  await dialog.getByRole('button', { name: sdkText.ms.cancel! }).click();
  await expect(page.locator('#out')).toHaveText('error 4001');
  await malay.close();
});

test('a wallet on another chain is left alone: no preview, the wallet gets the request', async () => {
  const page = await openDapp('0x1');
  kawalCalls.length = 0;
  await page.click('#send');
  await expect(page.locator('#out')).toHaveText('sent 0x' + 'ab'.repeat(32));
  await expect(page.locator('kawal-preview')).toHaveCount(0);
  expect(kawalCalls).toEqual([]);
  await page.close();
});
