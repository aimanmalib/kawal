// Kawal Guard on official QIE dApps (decision 0062): for each dApp, sets up one transaction with the dApp's own
// controls, presses its button and records whether Kawal's preview opened before the wallet was asked to send, then
// presses Cancel and checks the wallet was still never asked. Writes one screenshot per dApp and prints the table rows
// of evidence/guard-dapps.md.
// The unpacked extension (packages/sdk/guard/dist; build it with `pnpm --filter kawal-sdk run build:guard`) runs in
// Chromium with a stand-in wallet put in each page before it loads: it answers the chain id and one of the project's
// own addresses (the deployer, which holds enough QIE for these amounts), forwards read calls to the first public QIE
// RPC, counts every request to send or sign and refuses all of them. Nothing is signed or sent. Kawal API calls carry
// the internal header, so nothing is counted on /stats.
// Usage: node scripts/guard-on-dapps.ts <out dir>   (Node 22 runs TypeScript directly)
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outArg = process.argv[2];
if (!outArg) throw new Error('usage: node scripts/guard-on-dapps.ts <out dir>');
const out = resolve(outArg);
mkdirSync(out, { recursive: true });

const read = <T>(f: string) => JSON.parse(readFileSync(join(root, f), 'utf8')) as T;
const net = read<{ rpc: string[]; chainId: number; kawal: { internalWallets: string[] } }>('config/mainnet.json');
const limits = read<{ stats: { internalHeader: string } }>('config/limits.json');
const account = net.kawal.internalWallets[0]!.toLowerCase(); // the deployer
const extension = join(root, 'packages/sdk/guard/dist');

const wallet = `(() => {
  const account = ${JSON.stringify(account)};
  const chainId = ${JSON.stringify('0x' + net.chainId.toString(16))};
  const rpc = ${JSON.stringify(net.rpc[0])};
  window.__kawalSends = 0;
  const request = async ({ method, params }) => {
    if (method === 'eth_chainId') return chainId;
    if (method === 'net_version') return String(${net.chainId});
    if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [account];
    if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
    if (method === 'wallet_getPermissions' || method === 'wallet_requestPermissions') return [{ parentCapability: 'eth_accounts' }];
    if (/^(eth_send|eth_sign|personal_sign|eth_signTypedData)/.test(method)) {
      window.__kawalSends += 1;
      throw Object.assign(new Error('this stand-in wallet does not sign'), { code: 4001 });
    }
    const res = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params || [] }) });
    const body = await res.json();
    if (body.error) throw Object.assign(new Error(body.error.message), { code: body.error.code });
    return body.result;
  };
  const provider = { isMetaMask: true, chainId, selectedAddress: account, networkVersion: String(${net.chainId}), request,
    on() { return provider; }, removeListener() { return provider; }, isConnected: () => true };
  window.ethereum = provider;
  const info = { uuid: 'stand-in', name: 'MetaMask', icon: 'data:image/svg+xml;base64,PHN2Zy8+', rdns: 'io.metamask' };
  const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
  window.addEventListener('eip6963:requestProvider', announce);
  announce();
})();`;

async function connect(page: Page): Promise<void> {
  const button = page.getByText('Connect Wallet', { exact: true }).first();
  if (await button.isVisible().catch(() => false)) {
    await button.click();
    await page.getByText('MetaMask', { exact: true }).first().click({ timeout: 10_000 });
    await page.waitForTimeout(3000);
  }
}

type Flow = { id: string; dapp: string; url: string; action: string; run: (page: Page) => Promise<void> };
const FLOWS: Flow[] = [
  {
    id: 'dex-stake',
    dapp: 'QIE Dex, stake page',
    url: 'https://www.dex.qie.digital/#/stake',
    action: 'Stake 0.01 QIE',
    run: async (page) => {
      await connect(page);
      await page.locator('input').first().fill('0.01');
      await page.waitForTimeout(1000);
      await page.getByRole('button', { name: 'Stake', exact: true }).first().click();
    },
  },
  {
    id: 'dex-swap',
    dapp: 'QIE Dex, swap page (Native Swap)',
    url: 'https://swap.dex.qie.digital/swap',
    action: 'Wrap 0.01 QIE into WQIE',
    run: async (page) => {
      await connect(page);
      await page.getByText('Native Swap', { exact: true }).first().click();
      await page.waitForTimeout(2000);
      await page.locator('input:visible').first().fill('0.01');
      await page.waitForTimeout(2000);
      await page.getByRole('button', { name: /^\s*Wrap/i }).last().click();
    },
  },
  {
    id: 'bridge',
    dapp: 'QIE Bridge',
    url: 'https://bridge.qie.digital/bridge',
    action: 'Bridge 1 QIE from QIE Mainnet to BSC',
    run: async (page) => {
      await connect(page);
      await page.locator('select').nth(0).selectOption({ label: 'QIE Mainnet' });
      await page.waitForTimeout(1000);
      await page.locator('select').nth(1).selectOption({ label: 'Binance Smart Chain' });
      await page.getByText('Choose an asset to bridge').first().click();
      await page.getByText('QIE Coin', { exact: true }).last().click();
      await page.waitForTimeout(2000);
      await page.locator('input[placeholder="0.00"]').first().fill('1');
      await page.waitForTimeout(2500);
      await page.getByRole('button', { name: /Bridge Now/ }).first().click();
    },
  },
];

const profile = mkdtempSync(join(tmpdir(), 'kawal-guard-dapps-'));
const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  locale: 'en-US',
  viewport: { width: 1366, height: 900 },
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
const rows: string[] = [];
try {
  await ctx.addInitScript(wallet);
  await ctx.route('https://kawal.sasateguh.com/**', (r) => r.continue({ headers: { ...r.request().headers(), [limits.stats.internalHeader]: '1' } }));
  for (const f of FLOWS) {
    const page = await ctx.newPage();
    const result: Record<string, unknown> = { id: f.id, at: new Date().toISOString() };
    try {
      await page.goto(f.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
      await page.waitForTimeout(7000);
      const pressed = Date.now();
      await f.run(page);
      const dialog = page.locator('kawal-preview').getByRole('button', { name: 'Continue to wallet' });
      await dialog.waitFor({ timeout: 75_000 });
      const seconds = Math.round((Date.now() - pressed) / 1000);
      const sendsBefore = await page.evaluate(() => (window as unknown as { __kawalSends: number }).__kawalSends);
      const said = await page.evaluate(() => document.querySelector('kawal-preview')?.shadowRoot?.querySelector('.box')?.textContent ?? '');
      await page.screenshot({ path: join(out, `guard-${f.id}.png`) });
      await page.locator('kawal-preview').getByRole('button', { name: 'Cancel' }).click();
      await page.waitForTimeout(2500);
      const sendsAfter = await page.evaluate(() => (window as unknown as { __kawalSends: number }).__kawalSends);
      Object.assign(result, { preview: true, seconds, sendsBefore, sendsAfter, said: said.replace(/\s+/g, ' ').slice(0, 300) });
      const first = sendsBefore === 0 && sendsAfter === 0;
      rows.push(`| ${f.dapp} (\`${new URL(f.url).host}\`) | ${f.action} | ${first ? 'Yes' : 'No'}, after ${seconds} s |`);
    } catch (e) {
      Object.assign(result, { preview: false, error: String(e).slice(0, 200) });
      await page.screenshot({ path: join(out, `guard-${f.id}-failed.png`) }).catch(() => undefined);
      rows.push(`| ${f.dapp} (\`${new URL(f.url).host}\`) | ${f.action} | Not reached: ${String(e).split('\n')[0]!.slice(0, 80)} |`);
    }
    process.stdout.write(JSON.stringify(result) + '\n');
    await page.close();
  }
} finally {
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
}
process.stdout.write(rows.join('\n') + '\n');
