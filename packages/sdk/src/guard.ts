// Kawal Guard: puts wrapProvider in front of every wallet a page can reach, so any dApp on QIE shows Kawal's preview
// before the wallet opens, without the dApp doing anything. Runs in the page itself (the extension's MAIN-world
// content script, at document_start), which is where dApps look for wallets:
//   - `window.ethereum` and `window.qie` (QIE Wallet sets both): the current value is wrapped, and a value a wallet
//     assigns later is wrapped when the page reads it;
//   - EIP-6963: an `eip6963:announceProvider` event is stopped before the page's own listeners see it and sent
//     again with the wrapped provider and the same info.
// The same provider always gets the same wrapper, so a dApp that finds a wallet both ways sees one object.
// A property a wallet made non-configurable cannot be replaced; it is left alone and reported in `skipped`.
import { wrapProvider, type Eip1193Provider, type WrapOptions } from './wrap.js';

export const GUARDED_GLOBALS = ['ethereum', 'qie'] as const;

export interface GuardOptions {
  /** Wraps one provider; defaults to wrapProvider with `wrapOptions`. Tests pass their own. */
  wrap?: (provider: Eip1193Provider) => Eip1193Provider;
  wrapOptions?: WrapOptions;
}

export interface GuardHandle {
  /** Globals that could not be guarded because a wallet locked them. */
  skipped: string[];
  /** How many distinct providers have been wrapped so far. */
  wrapped: () => number;
}

interface AnnounceDetail {
  info: unknown;
  provider: Eip1193Provider;
}

const isProvider = (p: unknown): p is Eip1193Provider => typeof p === 'object' && p !== null && typeof (p as Eip1193Provider).request === 'function';

export function installGuard(win: Window, options: GuardOptions = {}): GuardHandle {
  const wrapOne = options.wrap ?? ((p: Eip1193Provider) => wrapProvider(p, options.wrapOptions ?? {}));
  const wrappers = new WeakMap<object, Eip1193Provider>();
  const ours = new WeakSet<object>();
  let count = 0;

  const guard = <T>(p: T): T => {
    if (!isProvider(p) || ours.has(p)) return p;
    let w = wrappers.get(p);
    if (!w) {
      w = wrapOne(p);
      wrappers.set(p, w);
      ours.add(w);
      count += 1;
    }
    return w as T;
  };

  const skipped: string[] = [];
  const target = win as unknown as Record<string, unknown>;
  for (const key of GUARDED_GLOBALS) {
    const desc = Object.getOwnPropertyDescriptor(win, key);
    if (desc && !desc.configurable) {
      skipped.push(key);
      continue;
    }
    // A wallet that defined an accessor keeps its own getter and setter underneath ours.
    let current: unknown = desc && !desc.get ? desc.value : undefined;
    Object.defineProperty(target, key, {
      configurable: true,
      enumerable: desc?.enumerable ?? true,
      get: () => guard(desc?.get ? desc.get.call(win) : current),
      set: (v: unknown) => {
        if (desc?.set) desc.set.call(win, v);
        else current = v;
      },
    });
  }

  const resent = new WeakSet<object>();
  win.addEventListener(
    'eip6963:announceProvider',
    (event: Event) => {
      const detail = (event as CustomEvent<AnnounceDetail>).detail;
      if (!detail || resent.has(detail) || !isProvider(detail.provider) || ours.has(detail.provider)) return;
      event.stopImmediatePropagation();
      const again = Object.freeze({ info: detail.info, provider: guard(detail.provider) });
      resent.add(again);
      win.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: again }));
    },
    true,
  );

  return { skipped, wrapped: () => count };
}
