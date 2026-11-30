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
  /** Bodies POSTed to /v1/keys. */
  keys: unknown[];
}

/** The attester wallet's latest attestation in the mocks: an older check of the token page's token, mined later. */
export const ATTESTED = { verdict: 3, reportBlock: 11900002, reportHash: '0x' + 'cd'.repeat(32), block: 11908411, tx: '0x' + 'e7'.repeat(32) };

export const SWAP_ROUTER = '0x00000000000000000000000000000000000a11ce';
export const TRAP = '0x00000000000000000000000000000000000d0d0e';
/** A token whose QIE Oracle feed is 27 h old: the quote falls back to a trial sale (oracle check off) and says so. */
export const STALE = '0x00000000000000000000000000000000000057a1';

/**
 * A guarded quote shaped like POST /v1/swap/quote: QUSDC with the oracle acknowledgement; TRAP and the configured
 * trap test token refused. TRAP does not say its decimals; the configured one answers symbol() and decimals().
 */
function swapQuote(lang: string, body: { from: string; tokenOut: string; amountIn: string }) {
  const out = body.tokenOut.toLowerCase();
  const fixtureTrap = out === String(mainnet.kawal.fixtures.trap).toLowerCase();
  const trap = out === TRAP || fixtureTrap;
  const stale = out === STALE;
  const p = fixture('simulate');
  p.warnings = [];
  return {
    block: 100,
    router: SWAP_ROUTER,
    path: [mainnet.tokens.wqie.address, body.tokenOut],
    amountIn: body.amountIn,
    priced: !trap,
    poolQuote: '146900',
    token: fixtureTrap ? { symbol: 'TRAP', decimals: 6 } : trap ? { symbol: null, decimals: null } : { symbol: 'QUSDC', decimals: 6 },
    measured: trap ? null : { delivered: '146536', buyTaxBps: 0, sellTaxBps: 0, oracleDevBps: 493 },
    refusal: trap ? { error: 'SellProbeFailed', args: [] } : null,
    guard: trap || stale
      ? { minOut: '145431', maxTaxBps: 100, maxOracleDevBps: 10000, probeBps: 100, maxOracleAge: 86400 }
      : { minOut: '145070', maxTaxBps: 100, maxOracleDevBps: 593, probeBps: 0, maxOracleAge: 86400 },
    ack: trap || stale ? null : 'oracle-deviation',
    oracleStale: stale ? { feed: '0x3Bc617cF3A4Bb77003e4c556B87b13D556903D17', ageSeconds: 97_200, maxAgeSeconds: 86_400 } : null,
    deadline: Math.floor(Date.now() / 1000) + 1200,
    staleAfterBlocks: 5,
    tx: { chainId: 1990, from: body.from, to: SWAP_ROUTER, data: '0x12345678', value: '0xde0b6b3a7640000', gas: '0xc3500' },
    preview: { ...p, warnings: [], lang },
  };
}

/** GET /v1/approvals/:owner: `empty.qie` holds nothing, `nobody.qie` is unregistered, anything else holds the fixture. */
export const NAMED_OWNER = '0x4ddb5933824e9b77ad213eacca9f717eda3b0030';
function approvalsReport(lang: string, who: string) {
  const name = who.endsWith('.qie') ? who : null;
  const r = fixture('approvals');
  r.owner = name ? NAMED_OWNER : who.toLowerCase();
  r.name = name;
  if (who === 'empty.qie') r.items = [];
  r.items = r.items.map((i: { warnings: { id: string; level: string; params: Record<string, string> }[] }) => ({
    ...i,
    warnings: i.warnings.map((w) => ({ ...w, levelLabel: t(lang, 'levels.' + w.level), title: t(lang, `rules.${w.id}.title`, w.params), detail: t(lang, `rules.${w.id}.detail`, w.params) })),
  }));
  return r;
}

/** GET /v1/lend/:owner: a real borrower recorded at a pinned block; `idle.qie` has no position; `thin.qie` and
 *  `under.qie` are the same borrower with the health put under the alert line and under 1 (level display only). */
function lendReport(who: string) {
  const r = fixture('lend');
  r.name = who.endsWith('.qie') ? who : null;
  if (who === 'idle.qie') return { ...r, active: false, markets: r.markets.map((m: object) => ({ ...m, supplied: '0', borrowed: '0' })), health: null, borrowedUsd: 0, suppliedUsd: 0 };
  if (who === 'thin.qie') return { ...r, health: 1.1 };
  if (who === 'under.qie') return { ...r, health: 0.95 };
  return r;
}

/** KawalPlans in the mocks: the contract of e2e/fixtures/plans-account.json, which the API test keeps equal to its answer. */
export const PLANS: string = fixture('plans-account').contract;

/** GET /v1/plans and /v1/plans/:owner: not deployed unless `plans` is given; then the recorded account answer, changed by it. */
export interface PlansMock {
  balance?: string;
  /** Plan id → what KawalPlans charges, in base units. */
  prices?: Record<string, string>;
  /** Plan id → the paidUntil (Unix seconds) of a plan that is active now. */
  active?: Record<string, number>;
}

/** POST /v1/keys in the mocks: the key shown once (32 bytes in base64url, like the API's). */
export const API_KEY = 'kawalTestKey_' + 'A'.repeat(30);
/** GET /v1/keys/challenge in the mocks: the message the wallet is asked to sign, in the page's language. */
export const keyMessage = (account: string, lang: string) =>
  `kawal.sasateguh.com wants you to sign in with your Ethereum account:\n${account}\n\n${t(lang, 'api.keys.statement')}\n\nURI: https://kawal.sasateguh.com\nVersion: 1\nChain ID: 1990\nNonce: ${'ab'.repeat(24)}\nIssued At: 2026-11-30T12:00:00.000Z\nExpiration Time: 2026-11-30T12:10:00.000Z`;

function plansAnswer(path: string, lang: string, plans: PlansMock | undefined): unknown {
  if (path === '/v1/plans') {
    const list = fixture('plans-' + (lang === 'ms' ? 'ms' : 'en'));
    return plans ? { ...list, deployed: true, contract: PLANS } : list;
  }
  const owner = decodeURIComponent(/^\/v1\/plans\/([^/]+)$/.exec(path)?.[1] ?? '').toLowerCase();
  if (!plans) return { deployed: false, account: owner, name: null };
  const a = fixture('plans-account');
  const prices = plans.prices ?? {};
  const active = plans.active ?? {};
  return {
    ...a,
    account: owner,
    balance: plans.balance ?? a.balance,
    plans: a.plans.map((p: { id: string; price: string }) => ({ ...p, price: prices[p.id] ?? p.price, ...(active[p.id] ? { paidUntil: active[p.id], active: true } : {}) })),
  };
}

/** A wallet (no contract code): the token page shows the wallet note for it instead of a token check. */
export const WALLET = '0x00000000000000000000000000000000000e0a11';
/** A contract that is not a token (decimals() reverts): the token page shows the contract note. */
export const CONTRACT = '0x00000000000000000000000000000000000c0de0';

export async function mockApi(page: Page, opts: { swap?: boolean; stats?: object; plans?: PlansMock } = {}): Promise<Seen> {
  const seen: Seen = { simulate: [], keys: [] };
  // The token page asks the public RPC what an address is: WALLET has no code, CONTRACT has code but is not a token,
  // every other address answers as a token.
  // A test that answers the RPC itself (chain-read) routes it again, and its route wins.
  await page.route(mainnet.rpc[0] + '**', async (route) => {
    const body = route.request().postDataJSON() as { method?: string; params?: unknown[] } | null;
    const reply = (o: object) => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...o }) });
    if (body?.method === 'eth_getCode') return reply({ result: String(body.params?.[0] ?? '').toLowerCase() === WALLET ? '0x' : '0x6080604052' });
    if (body?.method === 'eth_call') {
      const to = String((body.params?.[0] as { to?: string })?.to ?? '').toLowerCase();
      return to === CONTRACT ? reply({ error: { code: 3, message: 'execution reverted' } }) : reply({ result: '0x' + '0'.repeat(62) + '12' });
    }
    return route.fulfill({ status: 502, headers: { 'access-control-allow-origin': '*' }, body: 'not mocked' });
  });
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
    if (url.pathname === '/v1/swap/config' && opts.swap) {
      const tokens = ['qusdc', 'weth'].map((k) => mainnet.tokens[k]);
      return json({ router: SWAP_ROUTER, chainId: 1990, maxAmountWei: '2000000000000000000000', staleAfterBlocks: 5, tokens });
    }
    if (url.pathname === '/v1/swap/quote' && opts.swap) return json(swapQuote(lang, route.request().postDataJSON()));
    if (url.pathname.startsWith('/v1/token/')) {
      const r = fixture('token');
      return json({
        ...r,
        verdictLabel: t(lang, 'token.verdict.' + r.verdict),
        reasons: r.reasons.map((x: { code: string; params: Record<string, string> }) => ({ ...x, text: t(lang, 'token.reasons.' + x.code, x.params) })),
        attestation: { ...ATTESTED, verdictLabel: t(lang, 'token.verdict.' + ATTESTED.verdict) },
      });
    }
    const owner = /^\/v1\/approvals\/([^/]+)$/.exec(url.pathname)?.[1];
    if (owner === 'nobody.qie') {
      return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'name_not_found', message: t(lang, 'errors.nameNotFound', { name: owner }) }) });
    }
    if (owner) return json(approvalsReport(lang, owner));
    const lendOwner = /^\/v1\/lend\/([^/]+)$/.exec(url.pathname)?.[1];
    if (lendOwner) return json(lendReport(lendOwner));
    if (url.pathname === '/v1/plans' || url.pathname.startsWith('/v1/plans/')) return json(plansAnswer(url.pathname, lang, opts.plans));
    if (url.pathname === '/v1/keys/challenge') {
      const account = (url.searchParams.get('account') ?? '').toLowerCase();
      return json({ account, message: keyMessage(account, lang), nonce: 'ab'.repeat(24), issuedAt: '2026-11-30T12:00:00.000Z', expiresAt: '2026-11-30T12:10:00.000Z' });
    }
    if (url.pathname === '/v1/keys' && route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as { account: string };
      seen.keys.push(body);
      const builder = opts.plans?.active?.builder ?? 0;
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ key: API_KEY, header: 'x-kawal-key', account: body.account.toLowerCase(), plan: 'builder', planId: 1, limitsTimes: 10, paidUntil: builder }),
      });
    }
    if (url.pathname === '/v1/stats') return json(opts.stats ?? fixture('stats'));
    if (url.pathname === '/v1/tokens') {
      const b = fixture('tokens');
      const checkedAt = Date.now() - 2 * 3_600_000 - 60_000;
      type Reason = { code: string; params: Record<string, string | number> };
      const words = (rs: Reason[] = []) => rs.map((x) => ({ ...x, text: t(lang, 'token.reasons.' + x.code, x.params) }));
      b.tokens = b.tokens.map((e: { report: { verdict: number; reasons?: Reason[] } | null }, i: number) => ({
        ...(e.report
          ? { ...e, report: { ...e.report, checkedAt, verdictLabel: t(lang, 'token.verdict.' + e.report.verdict), reasons: words(e.report.reasons) } }
          : e),
        attested: i === 0 ? { ...ATTESTED, verdictLabel: t(lang, 'token.verdict.' + ATTESTED.verdict) } : null,
      }));
      b.attestations = { count: 41, batches: 38, tokens: 20, last: { block: ATTESTED.block, tx: ATTESTED.tx }, toBlock: ATTESTED.block + 5 };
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
      // /swap and /plans: block height, sending and the receipt (status, delivered or logs set by the test through window).
      if (method === 'eth_blockNumber') return window.__block || '0x64';
      // /plans: the message signed for an API key (no transaction).
      if (method === 'personal_sign') return '0x' + '5e'.repeat(65);
      if (method === 'eth_sendTransaction') { window.__sent = params[0]; return '0x' + 'ab'.repeat(32); }
      if (method === 'eth_getTransactionReceipt') {
        const ok = window.__receiptStatus !== '0x0';
        const word = (n) => BigInt(n).toString(16).padStart(64, '0');
        // A test may give the logs itself (window.__receiptLogs: /plans reads a Subscribed event).
        const logs = window.__receiptLogs || (ok ? [{ address: '0x00000000000000000000000000000000000a11ce', topics: ['0x1', '0x2', '0x3', '0x4'], data: '0x' + word(1) + word(10n ** 18n) + word(146600) + word(0).repeat(4) }] : []);
        return { status: ok ? '0x1' : '0x0', logs };
      }
      throw new Error('unsupported ' + method);
    },
  };
  const info = { uuid: 'test-wallet', name: 'Test Wallet', icon: 'data:image/svg+xml;base64,PHN2Zy8+', rdns: 'test.wallet' };
  window.addEventListener('eip6963:requestProvider', () => {
    window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
  });
})();`;
