// Captures the Kawal Guard scene of the demo video on the official QIE Dex stake page: the unpacked extension
// (packages/sdk/guard/dist, build it first with `pnpm --filter kawal-sdk run build:guard`) in Chromium, a stand-in
// wallet that cannot sign, and a stake of 0.01 QIE that opens Kawal's preview before the wallet (decision 0062).
// The stand-in answers the chain id and the project's demo wallet, forwards read calls to the first public QIE RPC and
// refuses to send; the Kawal API answers live with the internal header, so nothing is counted on /stats. The dialog is
// closed with Cancel, so no transaction reaches any wallet.
// Writes <out>/guard-dapp-before.png (the page with the amount typed) and <out>/guard-dapp.png (the dialog open),
// 1280 CSS px at scale 1.5 and the height of the video's browser view, and prints the dialog's box in CSS px for the
// KOTAK table of video/index.tmpl.
// Usage: node scripts/capture-guard.ts <out dir>   (Node 22 runs TypeScript directly)
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outArg = process.argv[2];
if (!outArg) throw new Error('usage: node scripts/capture-guard.ts <out dir>');
const out = resolve(outArg);
mkdirSync(out, { recursive: true });

// The video's browser view (video/index.tmpl: L.w 1264 px for 1280 CSS px, L.h 820 px less a 52 px bar).
const CSS = 1280;
const VH = Math.round((820 - 52) / (1264 / CSS));
const extension = join(root, 'packages/sdk/guard/dist');
const net = JSON.parse(readFileSync(join(root, 'config/mainnet.json'), 'utf8')) as { rpc: string[]; chainId: number };
const gallery = JSON.parse(readFileSync(join(root, 'config/gallery.json'), 'utf8')) as { previewFrom: string };
const limits = JSON.parse(readFileSync(join(root, 'config/limits.json'), 'utf8')) as { stats: { internalHeader: string } };
const DAPP = 'https://www.dex.qie.digital/#/stake';
const account = gallery.previewFrom.toLowerCase();

// A wallet that never signs: chain id and account, reads forwarded to the public RPC, every send refused.
const wallet = `(() => {
  const account = ${JSON.stringify(account)};
  const chainId = ${JSON.stringify('0x' + net.chainId.toString(16))};
  const rpc = ${JSON.stringify(net.rpc[0])};
  const request = async ({ method, params }) => {
    if (method === 'eth_chainId') return chainId;
    if (method === 'net_version') return String(${net.chainId});
    if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [account];
    if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
    if (/^(eth_send|eth_sign|personal_sign|wallet_)/.test(method)) {
      throw Object.assign(new Error('this stand-in wallet does not sign'), { code: 4200 });
    }
    const res = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params || [] }) });
    const body = await res.json();
    if (body.error) throw Object.assign(new Error(body.error.message), { code: body.error.code });
    return body.result;
  };
  const provider = { isMetaMask: true, chainId, selectedAddress: account, request,
    on() { return provider; }, removeListener() { return provider; }, isConnected: () => true };
  window.ethereum = provider;
  const info = { uuid: 'stand-in', name: 'MetaMask', icon: 'data:image/svg+xml;base64,PHN2Zy8+', rdns: 'io.metamask' };
  window.addEventListener('eip6963:requestProvider', () =>
    window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) })));
})();`;

const profile = mkdtempSync(join(tmpdir(), 'kawal-guard-shot-'));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  locale: 'en-US',
  viewport: { width: CSS, height: VH },
  deviceScaleFactor: 1.5,
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
try {
  await ctx.addInitScript(wallet);
  await ctx.route('https://kawal.sasateguh.com/**', (r) => r.continue({ headers: { ...r.request().headers(), [limits.stats.internalHeader]: '1' } }));
  const page = await ctx.newPage();
  await page.goto(DAPP, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.getByText('Connect Wallet', { exact: true }).first().click({ timeout: 30_000 });
  await page.getByText('MetaMask', { exact: true }).first().click({ timeout: 10_000 });
  await page.getByText(account.slice(0, 4), { exact: false }).first().waitFor({ timeout: 30_000 }).catch(() => undefined);
  await page.locator('input').first().fill('0.01');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, 'guard-dapp-before.png') });
  await page.getByRole('button', { name: 'Stake', exact: true }).first().click();
  await page.locator('kawal-preview').getByRole('button', { name: 'Continue to wallet' }).waitFor({ timeout: 90_000 });
  await page.waitForTimeout(400);
  const box = await page.evaluate(() => {
    const b = document.querySelector('kawal-preview')?.shadowRoot?.querySelector('.box')?.getBoundingClientRect();
    return b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } : null;
  });
  await page.screenshot({ path: join(out, 'guard-dapp.png') });
  await page.locator('kawal-preview').getByRole('button', { name: 'Cancel' }).click();
  process.stdout.write(JSON.stringify({ height: VH, dialog: box }) + '\n');
} finally {
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
}
