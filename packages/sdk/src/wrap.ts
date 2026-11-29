// wrapProvider: an EIP-1193 provider that previews every eth_sendTransaction on QIE Mainnet with Kawal
// before the wallet sees it. Fail-open by default (PRD K15): if Kawal does not answer in time the
// transaction continues with a notice, because a safety tool that breaks the dApp gets uninstalled.
// `failClosed: true` stops the transaction instead. Other methods and chains pass through untouched.
import { createKawal, KawalError, type Kawal, type KawalOptions } from './client.js';
import { translator } from './i18n/index.js';
import { showNotice, showPreviewModal } from './modal.js';
import { chainData } from './registry/generated.js';
import type { Preview, TxRequest } from './types.js';

export const QIE_MAINNET_ID: number = chainData.id;

export interface Eip1193Provider {
  request(args: { method: string; params?: unknown }): Promise<unknown>;
}

export type PreviewOutcome =
  | { kind: 'preview'; tx: TxRequest; preview: Preview }
  | { kind: 'unavailable'; tx: TxRequest; reason: string };

export interface WrapOptions extends KawalOptions {
  /** Existing client; otherwise one is made from the other options. */
  kawal?: Kawal;
  /** Decide whether to continue. Default: the built-in modal in a browser, continue elsewhere. */
  onPreview?: (outcome: PreviewOutcome) => boolean | Promise<boolean>;
  /** Stop the transaction when the preview is unavailable (default false = continue with a notice). */
  failClosed?: boolean;
}

/** EIP-1193 error 4001 (user rejected): what wallets throw when a request is declined. */
export class PreviewRejectedError extends Error {
  readonly code = 4001;
  constructor(message: string) {
    super(message);
    this.name = 'PreviewRejectedError';
  }
}

const hasDom = () => typeof document !== 'undefined' && !!document.body;

async function defaultDecision(outcome: PreviewOutcome, lang: string | undefined): Promise<boolean> {
  if (!hasDom()) return true;
  if (outcome.kind === 'preview') return showPreviewModal(outcome.preview, lang);
  showNotice(translator(lang)('unavailable', { reason: outcome.reason }));
  return true;
}

export function wrapProvider<P extends Eip1193Provider>(provider: P, options: WrapOptions = {}): P {
  const kawal = options.kawal ?? createKawal(options);
  const t = translator(options.lang);

  async function guard(args: { method: string; params?: unknown }): Promise<unknown> {
    const raw = (Array.isArray(args.params) ? args.params[0] : undefined) as Partial<TxRequest> | undefined;
    // A wallet that cannot say its chain (locked, mid-setup) gets the request untouched: the wrapper never breaks a dApp.
    const chainId = Number(await provider.request({ method: 'eth_chainId' }).catch(() => null));
    if (!raw || chainId !== QIE_MAINNET_ID) return provider.request(args);

    const from = raw.from ?? ((await provider.request({ method: 'eth_accounts' })) as string[] | undefined)?.[0];
    const tx: TxRequest = { ...raw, from: from ?? '' };
    let outcome: PreviewOutcome;
    try {
      if (!from) throw new KawalError('no sender address', 0, 'no_sender');
      outcome = { kind: 'preview', tx, preview: await kawal.simulate(tx) };
    } catch (err) {
      outcome = { kind: 'unavailable', tx, reason: err instanceof KawalError ? err.code : 'error' };
    }

    if (outcome.kind === 'unavailable' && options.failClosed) {
      if (options.onPreview) await options.onPreview(outcome);
      throw new PreviewRejectedError(t('blocked', { reason: outcome.reason }));
    }
    const ok = options.onPreview ? await options.onPreview(outcome) : await defaultDecision(outcome, options.lang);
    if (!ok) throw new PreviewRejectedError(t('rejected'));
    return provider.request(args);
  }

  return new Proxy(provider, {
    get(target, prop, receiver) {
      if (prop === 'request') {
        return (args: { method: string; params?: unknown }) => (args?.method === 'eth_sendTransaction' ? guard(args) : target.request(args));
      }
      const value: unknown = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
}
