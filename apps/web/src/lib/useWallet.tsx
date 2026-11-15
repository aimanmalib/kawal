// Wallet state shared by the header button and the transaction form.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { connect, discoverWallets, type Eip1193, type WalletInfo } from './wallet';

type Status = 'idle' | 'choosing' | 'connecting' | 'connected' | 'none' | 'error' | 'wrongChain';

interface WalletValue {
  status: Status;
  account: string | null;
  /** Provider of the connected wallet; /swap sends through it. */
  provider: Eip1193 | null;
  wallets: WalletInfo[];
  start: () => Promise<void>;
  choose: (w: WalletInfo) => Promise<void>;
  cancel: () => void;
}

const WalletContext = createContext<WalletValue | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('idle');
  const [account, setAccount] = useState<string | null>(null);
  const [provider, setProvider] = useState<Eip1193 | null>(null);
  const [wallets, setWallets] = useState<WalletInfo[]>([]);

  const choose = useCallback(async (w: WalletInfo) => {
    setStatus('connecting');
    try {
      const r = await connect(w.provider);
      setAccount(r.account);
      setProvider(w.provider);
      setStatus(r.chainOk ? 'connected' : 'wrongChain');
    } catch {
      setStatus('error');
    }
  }, []);

  const start = useCallback(async () => {
    setStatus('connecting');
    const found = await discoverWallets(window);
    setWallets(found);
    if (found.length === 0) return setStatus('none');
    if (found.length === 1 && found[0]) return choose(found[0]);
    setStatus('choosing');
  }, [choose]);

  const cancel = useCallback(() => setStatus(account ? 'connected' : 'idle'), [account]);

  const value = useMemo(() => ({ status, account, provider, wallets, start, choose, cancel }), [status, account, provider, wallets, start, choose, cancel]);
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletValue {
  const v = useContext(WalletContext);
  if (!v) throw new Error('WalletProvider missing');
  return v;
}
