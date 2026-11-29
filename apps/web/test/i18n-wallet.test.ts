import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogs, lookup, pickLocale, translate } from '../src/lib/i18n';
import { addChainParams, discoverWallets, ensureChain, isQieWallet, safeIcon, type Eip1193 } from '../src/lib/wallet';
import mainnet from '../../../config/mainnet.json';

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? sources(join(dir, d.name)) : /\.tsx?$/.test(d.name) ? [join(dir, d.name)] : []));
}

describe('ui text', () => {
  it('every literal web.* key used in the app exists in every language', () => {
    const src = join(import.meta.dirname, '../src');
    const keys = new Set<string>();
    for (const f of sources(src)) for (const m of readFileSync(f, 'utf8').matchAll(/'(web\.[A-Za-z.]+[A-Za-z])'/g)) if (m[1]) keys.add(m[1]);
    expect(keys.size).toBeGreaterThan(40);
    for (const [locale, tree] of Object.entries(catalogs)) {
      // A plural key (read through pluralKey) is used by its stem: its `.other` form must exist.
      const missing = [...keys].filter((k) => lookup(tree, k) === undefined && lookup(tree, k + '.other') === undefined);
      expect(missing, locale).toEqual([]);
    }
  });

  it('every built key (examples, legs, tx fields) exists in every language', () => {
    const built = [
      ...['approve', 'token', 'board'].flatMap((k) => ['title', 'body'].map((p) => `web.examples.${k}.${p}`)),
      ...['buy', 'transfer', 'sell'].map((k) => `web.token.leg.${k}`),
      ...['from', 'to', 'data', 'value'].flatMap((k) => [`web.tx.${k}`, `web.tx.${k}Hint`]),
      ...['buyFailed', 'sellFailed', 'severeTax', 'tax', 'ownerPowers', 'topHolder', 'unverified', 'noPool', 'emptyPool'].map(
        (k) => `web.tokens.summary.items.${k}.other`,
      ),
    ];
    for (const [locale, tree] of Object.entries(catalogs)) expect(built.filter((k) => lookup(tree, k) === undefined), locale).toEqual([]);
  });

  it('picks the language from the query, then storage, then the browser', () => {
    expect(pickLocale('ms', 'en', ['en-US'])).toBe('ms');
    expect(pickLocale(null, 'ms', ['en-US'])).toBe('ms');
    expect(pickLocale(null, null, ['ms-MY', 'en'])).toBe('ms');
    expect(pickLocale('xx', null, ['fr-FR'])).toBe('en');
  });

  it('fills placeholders and falls back to the key', () => {
    expect(translate('en', 'web.common.atBlock', { block: '1,000' })).toBe('Block 1,000');
    expect(translate('ms', 'web.common.atBlock', { block: '1,000' })).toBe('Blok 1,000');
    expect(translate('ms', 'web.nope')).toBe('web.nope');
  });
});

function fakeWallet(start: string, knows: boolean) {
  let chainId = start;
  const calls: string[] = [];
  const provider: Eip1193 = {
    async request({ method, params }) {
      calls.push(method);
      if (method === 'eth_chainId') return chainId;
      if (method === 'wallet_switchEthereumChain') {
        if (!knows) throw Object.assign(new Error('unknown chain'), { code: 4902 });
        chainId = (params?.[0] as { chainId: string }).chainId;
        return null;
      }
      if (method === 'wallet_addEthereumChain') {
        knows = true;
        chainId = (params?.[0] as { chainId: string }).chainId;
        return null;
      }
      throw new Error('unexpected ' + method);
    },
  };
  return { provider, calls };
}

describe('wallet', () => {
  it('adds QIE mainnet (1990) when the wallet does not know it', async () => {
    const w = fakeWallet('0x1', false);
    expect(await ensureChain(w.provider)).toBe(true);
    expect(w.calls).toEqual(['eth_chainId', 'wallet_switchEthereumChain', 'wallet_addEthereumChain', 'eth_chainId']);
    expect(addChainParams()).toMatchObject({ chainId: '0x7c6', nativeCurrency: { symbol: 'QIE', decimals: 18 } });
  });

  it('does nothing when already on QIE mainnet', async () => {
    const w = fakeWallet('0x7c6', true);
    expect(await ensureChain(w.provider)).toBe(true);
    expect(w.calls).toEqual(['eth_chainId']);
  });

  it('keeps only data: icons from announced wallets', () => {
    expect(safeIcon('data:image/svg+xml;base64,AAAA')).toMatch(/^data:/);
    expect(safeIcon('https://example.com/i.png')).toBe('');
    expect(safeIcon('javascript:alert(1)')).toBe('');
    expect(safeIcon(42)).toBe('');
  });

  it('lists QIE Wallet first, found by its EIP-6963 id, whatever order the wallets announce in', async () => {
    const win = new EventTarget();
    const provider: Eip1193 = { request: async () => null };
    const announce = (name: string, rdns: string) =>
      win.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info: { uuid: name, name, icon: '', rdns }, provider } }));
    win.addEventListener('eip6963:requestProvider', () => {
      announce('MetaMask', 'io.metamask');
      announce('QIE Wallet', mainnet.qieWallet.rdns);
      announce('Rabby', 'io.rabby');
    });
    const found = await discoverWallets(win as unknown as Window, 0);
    expect(found.map((w) => w.name)).toEqual(['QIE Wallet', 'MetaMask', 'Rabby']);
    expect(found.map(isQieWallet)).toEqual([true, false, false]);
  });

  it('falls back to window.qie, then window.ethereum, when no wallet announces itself', async () => {
    const provider: Eip1193 = { request: async () => null };
    const qie = Object.assign(new EventTarget(), { qie: provider, ethereum: provider });
    expect(await discoverWallets(qie as unknown as Window, 0)).toMatchObject([{ name: mainnet.qieWallet.name, rdns: mainnet.qieWallet.rdns }]);
    const other = Object.assign(new EventTarget(), { ethereum: provider });
    expect(await discoverWallets(other as unknown as Window, 0)).toMatchObject([{ name: 'Browser wallet', rdns: '' }]);
    expect(await discoverWallets(new EventTarget() as unknown as Window, 0)).toEqual([]);
  });
});
