// Captures the Kawal Guard scene of the demo video: the unpacked extension (packages/sdk/guard/dist, build it first
// with `pnpm --filter kawal-sdk run build:guard`) in Chromium, on a dApp page that contains no Kawal code, with the
// preview dialog open. The page and the Kawal API are answered by routes; the API answer is the live preview recorded
// in e2e-guard/fixtures (POST /v1/simulate with the internal header), so nothing is counted on /stats.
// Writes <out>/guard-dapp-before.png (the dApp alone) and <out>/guard-dapp.png (the dialog open), 1280 CSS px at
// scale 1.5 and the height of the video's browser view, and prints the dialog's box in CSS px for the KOTAK table of
// video/index.tmpl.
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
const preview = readFileSync(join(root, 'e2e-guard/fixtures/simulate-en.json'), 'utf8');
const token = (JSON.parse(preview) as { to: string }).to;
const DAPP = 'https://dapp.example/';
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Some QIE dApp</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f3f1ec;font:18px/1.5 system-ui,sans-serif;color:#222}
main{background:#fff;border:1px solid #ddd;border-radius:16px;padding:32px 36px;width:440px}h1{font-size:26px;margin:0 0 8px}
p{margin:0 0 20px;color:#555}button{font:inherit;padding:12px 18px;border-radius:10px;border:1px solid #222;background:#222;color:#fff}</style></head>
<body><main><h1>Some QIE dApp</h1><p>Approve QUSDC so this app can trade it for you.</p><button id="send">Approve QUSDC</button></main>
<script>
  let found = null;
  window.addEventListener('eip6963:announceProvider', (e) => { found = e.detail.provider; });
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  document.getElementById('send').onclick = () => found.request({ method: 'eth_sendTransaction', params: [{
    from: '0x4ddb5933824e9b77ad213eacca9f717eda3b0030', to: '${token}',
    data: '0x095ea7b3' + '1111111111111111111111111111111111111111'.padStart(64, '0') + 'f'.repeat(64) }] }).catch(() => {});
</script></body></html>`;
// A wallet that never signs: it answers the chain id and the account, nothing else.
const wallet = `(() => {
  const provider = { async request({ method }) {
    if (method === 'eth_chainId') return '0x7c6';
    if (method === 'eth_accounts') return ['0x4ddb5933824e9b77ad213eacca9f717eda3b0030'];
    throw Object.assign(new Error('this stand-in wallet does not sign'), { code: 4200 });
  } };
  const info = { uuid: 'stand-in', name: 'Wallet', icon: 'data:image/svg+xml;base64,PHN2Zy8+', rdns: 'example.wallet' };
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
  await ctx.route(DAPP + '**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: html }));
  await ctx.route('https://kawal.sasateguh.com/**', (r) =>
    r.request().method() === 'OPTIONS'
      ? r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' } })
      : r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: preview }),
  );
  const page = await ctx.newPage();
  await page.addInitScript(wallet);
  await page.goto(DAPP);
  await page.screenshot({ path: join(out, 'guard-dapp-before.png') });
  await page.click('#send');
  const dialog = page.locator('kawal-preview').getByRole('button', { name: 'Continue to wallet' });
  await dialog.waitFor();
  await page.waitForTimeout(300);
  const box = await page.evaluate(() => {
    const b = document.querySelector('kawal-preview')?.shadowRoot?.querySelector('.box')?.getBoundingClientRect();
    return b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } : null;
  });
  await page.screenshot({ path: join(out, 'guard-dapp.png') });
  process.stdout.write(JSON.stringify({ height: VH, dialog: box }) + '\n');
} finally {
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
}
