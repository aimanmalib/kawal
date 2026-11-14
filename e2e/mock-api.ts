// Answers /v1/* from e2e/fixtures in the browser test, wording warnings and verdicts from config/i18n the way
// the API does, so the language switch is tested end to end without a fork or RPC.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';

const root = join(import.meta.dirname, '..');
const read = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const mainnet = read('config/mainnet.json');
// Fixtures name mainnet addresses by key (`@qusdc`) so they always match config/mainnet.json.
const fixture = (name: string) =>
  JSON.parse(readFileSync(join(root, 'e2e/fixtures', name + '.json'), 'utf8').replaceAll('@qusdc', mainnet.tokens.qusdc.address));
const catalogs: Record<string, Record<string, unknown>> = { en: read('config/i18n/en.json'), ms: read('config/i18n/ms.json') };

function t(lang: string, key: string, params: Record<string, string | number> = {}): string {
  let node: unknown = catalogs[lang] ?? catalogs.en;
  for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
  const text = typeof node === 'string' ? node : key;
  return text.replace(/\{(\w+)\}/g, (w, n: string) => (n in params ? String(params[n]) : w));
}

export interface Seen {
  simulate: unknown[];
}

export async function mockApi(page: Page): Promise<Seen> {
  const seen: Seen = { simulate: [] };
  await page.route('**/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const lang = url.searchParams.get('lang') ?? 'en';
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/v1/simulate') {
      seen.simulate.push(route.request().postDataJSON());
      const p = fixture('simulate');
      p.warnings = p.warnings.map((w: { id: string; level: string; params: Record<string, string> }) => ({
        ...w,
        levelLabel: t(lang, 'levels.' + w.level),
        title: t(lang, `rules.${w.id}.title`, w.params),
        detail: t(lang, `rules.${w.id}.detail`, w.params),
      }));
      return json(p);
    }
    if (url.pathname.startsWith('/v1/token/')) {
      const r = fixture('token');
      return json({
        ...r,
        verdictLabel: t(lang, 'token.verdict.' + r.verdict),
        reasons: r.reasons.map((x: { code: string; params: Record<string, string> }) => ({ ...x, text: t(lang, 'token.reasons.' + x.code, x.params) })),
      });
    }
    if (url.pathname === '/v1/tokens') {
      const b = fixture('tokens');
      b.tokens = b.tokens.map((e: { report: { verdict: number } | null }) => (e.report ? { ...e, report: { ...e.report, verdictLabel: t(lang, 'token.verdict.' + e.report.verdict) } } : e));
      return json(b);
    }
    return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not_found', message: t(lang, 'errors.notFound') }) });
  });
  return seen;
}

/** A fake EIP-6963 wallet that starts on chain 1 and does not know QIE mainnet until it is added. */
export const fakeWalletScript = `(() => {
  let chainId = '0x1';
  let known = false;
  window.__walletCalls = [];
  const provider = {
    async request({ method, params }) {
      window.__walletCalls.push({ method, params });
      if (method === 'eth_requestAccounts') return ['0x4ddb5933824e9b77ad213eacca9f717eda3b0030'];
      if (method === 'eth_chainId') return chainId;
      if (method === 'wallet_switchEthereumChain') {
        if (!known) { const e = new Error('Unrecognized chain'); e.code = 4902; throw e; }
        chainId = params[0].chainId; return null;
      }
      if (method === 'wallet_addEthereumChain') { known = true; chainId = params[0].chainId; return null; }
      throw new Error('unsupported ' + method);
    },
  };
  const info = { uuid: 'test-wallet', name: 'Test Wallet', icon: 'data:image/svg+xml;base64,PHN2Zy8+', rdns: 'test.wallet' };
  window.addEventListener('eip6963:requestProvider', () => {
    window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
  });
})();`;
