// Wallet discovery (EIP-6963) with `window.qie` and `window.ethereum` fallbacks, plus adding/switching to QIE mainnet.
// QIE Wallet (EIP-6963 id `chain.qieWallet.rdns`) is listed first. Every read page works without a wallet; the wallet
// only fills the "from" address and signs guarded swaps.
import { chain } from './chain';

export interface Eip1193 {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}

export interface WalletInfo {
  uuid: string;
  name: string;
  icon: string;
  /** Reverse-DNS id from the EIP-6963 announcement ('' when the wallet gave none). */
  rdns: string;
  provider: Eip1193;
}

interface AnnounceDetail {
  info: { uuid: string; name: string; icon: string; rdns?: string };
  provider: Eip1193;
}

/** Collects announced wallets for `waitMs`, then adds the injected provider if none announced. */
export function discoverWallets(win: Window, waitMs = 300): Promise<WalletInfo[]> {
  const found = new Map<string, WalletInfo>();
  const onAnnounce = (e: Event) => {
    const d = (e as CustomEvent<AnnounceDetail>).detail;
    if (!d?.info?.uuid || !d.provider) return;
    const rdns = typeof d.info.rdns === 'string' ? d.info.rdns.slice(0, 80) : '';
    found.set(d.info.uuid, { uuid: d.info.uuid, name: String(d.info.name).slice(0, 40), icon: safeIcon(d.info.icon), rdns, provider: d.provider });
  };
  win.addEventListener('eip6963:announceProvider', onAnnounce);
  win.dispatchEvent(new Event('eip6963:requestProvider'));
  return new Promise((resolve) => {
    setTimeout(() => {
      win.removeEventListener('eip6963:announceProvider', onAnnounce);
      const globals = win as unknown as { qie?: Eip1193; ethereum?: Eip1193 };
      if (found.size === 0 && globals.qie) {
        found.set('qie', { uuid: 'qie', name: chain.qieWallet.name, icon: '', rdns: chain.qieWallet.rdns, provider: globals.qie });
      } else if (found.size === 0 && globals.ethereum) {
        found.set('injected', { uuid: 'injected', name: 'Browser wallet', icon: '', rdns: '', provider: globals.ethereum });
      }
      resolve(sortWallets([...found.values()]));
    }, waitMs);
  });
}

export const isQieWallet = (w: Pick<WalletInfo, 'rdns'>): boolean => w.rdns === chain.qieWallet.rdns;

/** QIE Wallet first; the others keep the order they announced in. */
export function sortWallets(list: WalletInfo[]): WalletInfo[] {
  return list.map((w, i) => ({ w, i })).sort((a, b) => Number(isQieWallet(b.w)) - Number(isQieWallet(a.w)) || a.i - b.i).map((x) => x.w);
}

/** Wallet icons must be data: images; anything else is dropped rather than loaded from a third party. */
export function safeIcon(icon: unknown): string {
  return typeof icon === 'string' && /^data:image\/(png|svg\+xml|webp|jpeg);/.test(icon) ? icon : '';
}

export const chainHex = '0x' + chain.id.toString(16);

export function addChainParams() {
  return {
    chainId: chainHex,
    chainName: chain.name,
    nativeCurrency: chain.native,
    rpcUrls: chain.rpc,
    blockExplorerUrls: [chain.explorer],
  };
}

export async function connect(provider: Eip1193): Promise<{ account: string; chainOk: boolean }> {
  const accounts = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
  const account = accounts?.[0];
  if (!account) throw new Error('no account');
  return { account, chainOk: await ensureChain(provider) };
}

/** Switches to chain 1990, adding it first when the wallet does not know it (error 4902). */
export async function ensureChain(provider: Eip1193): Promise<boolean> {
  const current = (await provider.request({ method: 'eth_chainId' })) as string;
  if (typeof current === 'string' && parseInt(current, 16) === chain.id) return true;
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chainHex }] });
  } catch (err) {
    const code = (err as { code?: number })?.code;
    if (code !== 4902 && code !== -32603) return false;
    await provider.request({ method: 'wallet_addEthereumChain', params: [addChainParams()] });
  }
  const after = (await provider.request({ method: 'eth_chainId' })) as string;
  return parseInt(after, 16) === chain.id;
}
