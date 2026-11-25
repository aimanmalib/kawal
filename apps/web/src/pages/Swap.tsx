// Guarded swap (PRD 4.11, beta): buy a token with QIE through KawalRouter. Hidden until the router is on
// mainnet; the quote is measured for the connected wallet's own address. Without a wallet, a visitor can ask
// for a read-only quote as the project's demo wallet (config/gallery.json previewFrom): nothing connects or signs.
import gallery from '../../../../config/gallery.json';
import mainnet from '../../../../config/mainnet.json';
import { useRef, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { SwapQuote } from '../components/SwapQuote';
import { ApiError, swapQuote, type ApiQuote, type ApiSwapConfig } from '../lib/api';
import { isAddress } from '../lib/classify';
import { formatUnits } from '../lib/format';
import { useT } from '../lib/locale';
import { parseQie, tokenMeta } from '../lib/swap';
import { useSwapConfig } from '../lib/useSwapConfig';
import { useWallet } from '../lib/useWallet';

const OTHER = 'other';
const DEMO_FROM = gallery.previewFrom;
const fixtures: Record<string, string | null> = mainnet.kawal.fixtures;
const REFUSED = fixtures[gallery.swapRefused] ?? null;

function SwapForm({ cfg }: { cfg: ApiSwapConfig }) {
  const { t, locale } = useT();
  const wallet = useWallet();
  const [choice, setChoice] = useState(cfg.tokens[0]?.address ?? OTHER);
  const [custom, setCustom] = useState('');
  const [amount, setAmount] = useState('');
  const [errors, setErrors] = useState<{ token?: string; amount?: string }>({});
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'loading' } | { kind: 'done'; q: ApiQuote; n: number; token: string; demo: boolean } | { kind: 'error'; msg: string }>({ kind: 'idle' });
  const resultRef = useRef<HTMLDivElement>(null);
  const max = formatUnits(cfg.maxAmountWei, 18, 0);
  const token = choice === OTHER ? custom.trim() : choice;

  const ask = async (from: string, tokenOut: string, wei: bigint, demo: boolean) => {
    setState({ kind: 'loading' });
    try {
      const q = await swapQuote({ from, tokenOut, amountIn: wei.toString() }, locale);
      setState((s) => ({ kind: 'done', q, n: s.kind === 'done' ? s.n + 1 : 0, token: tokenOut, demo }));
      requestAnimationFrame(() => resultRef.current?.focus());
    } catch (err) {
      setState({ kind: 'error', msg: err instanceof ApiError && err.message ? err.message : t('web.common.offline') });
    }
  };

  const run = async (e?: FormEvent) => {
    e?.preventDefault();
    const wei = parseQie(amount);
    const errs: typeof errors = {};
    if (!isAddress(token)) errs.token = 'web.swap.errToken';
    if (wei === null || wei > BigInt(cfg.maxAmountWei)) errs.amount = 'web.swap.errAmount';
    setErrors(errs);
    if (errs.token) return document.getElementById(choice === OTHER ? 'swap-custom' : 'swap-token')?.focus();
    if (errs.amount || wei === null || !wallet.account) return document.getElementById('swap-amount')?.focus();
    await ask(wallet.account, token, wei, false);
  };

  // Read only: the quote is measured for the demo wallet, so no wallet connects and the result cannot be signed.
  // The form shows what was asked: the refused test token is filled in as "other", an empty amount gets the demo amount.
  const demo = async (refused: boolean) => {
    const tokenOut = refused && REFUSED ? REFUSED : isAddress(token) ? token : (cfg.tokens[0]?.address ?? '');
    let wei = parseQie(amount);
    if (wei === null || wei > BigInt(cfg.maxAmountWei)) {
      setAmount(gallery.swapAmount);
      wei = parseQie(gallery.swapAmount)!;
    }
    if (refused && REFUSED) {
      setChoice(OTHER);
      setCustom(REFUSED);
    }
    setErrors({});
    await ask(DEMO_FROM, tokenOut, wei, true);
  };

  return (
    <>
      <form className="txform" onSubmit={run} noValidate>
        <div className="field">
          <label htmlFor="swap-token">{t('web.swap.token')}</label>
          <select id="swap-token" className="input" value={choice} onChange={(e) => setChoice(e.target.value)} aria-describedby="swap-token-hint">
            {cfg.tokens.map((x) => (
              <option key={x.address} value={x.address}>
                {x.symbol}
              </option>
            ))}
            <option value={OTHER}>{t('web.swap.tokenCustom')}</option>
          </select>
          <p id="swap-token-hint" className="field-hint">{t('web.swap.tokenHint')}</p>
        </div>
        {choice === OTHER && (
          <div className="field">
            <label htmlFor="swap-custom">{t('web.swap.tokenCustom')}</label>
            <input id="swap-custom" className="input mono" value={custom} onChange={(e) => setCustom(e.target.value)} spellCheck={false} autoComplete="off" autoCapitalize="off" aria-invalid={errors.token ? true : undefined} aria-describedby={errors.token ? 'swap-token-err' : undefined} />
            {errors.token && <p id="swap-token-err" className="field-err">{t(errors.token)}</p>}
          </div>
        )}
        <div className="field">
          <label htmlFor="swap-amount">{t('web.swap.amount')}</label>
          <input id="swap-amount" className="input mono" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" aria-invalid={errors.amount ? true : undefined} aria-describedby={errors.amount ? 'swap-amount-err' : 'swap-amount-hint'} />
          {errors.amount ? (
            <p id="swap-amount-err" className="field-err">{t(errors.amount, { max })}</p>
          ) : (
            <p id="swap-amount-hint" className="field-hint">{t('web.swap.amountHint', { max })}</p>
          )}
        </div>
        {wallet.account ? (
          <button type="submit" className="btn btn-accent btn-wide" disabled={state.kind === 'loading'} data-testid="swap-quote-btn">
            {state.kind === 'loading' ? t('web.swap.quoting') : t('web.swap.quote')}
          </button>
        ) : (
          <>
            <p className="note">{t('web.swap.connectFirst')}</p>
            <button type="button" className="btn btn-quiet btn-wide" onClick={() => void wallet.start()}>
              <Icon name="wallet" size={16} />
              {t('web.wallet.connect')}
            </button>
            <div className="swap-demo" data-testid="swap-demo">
              <p className="muted small">{t('web.swap.demoIntro')}</p>
              <button type="button" className="btn btn-accent btn-wide" disabled={state.kind === 'loading'} onClick={() => void demo(false)} data-testid="swap-demo-quote">
                {t('web.swap.demoQuote')}
              </button>
              {REFUSED && (
                <button type="button" className="btn btn-text" disabled={state.kind === 'loading'} onClick={() => void demo(true)} data-testid="swap-demo-refused">
                  {t('web.swap.demoRefused')}
                </button>
              )}
            </div>
          </>
        )}
      </form>
      <div ref={resultRef} tabIndex={-1} className="result-slot">
        {state.kind === 'loading' && <p className="note" role="status">{t('web.swap.quotingLong')}</p>}
        {state.kind === 'error' && <p className="alert tone-danger" role="alert">{state.msg}</p>}
        {state.kind === 'done' && (
          <SwapQuote key={state.n} q={state.q} token={tokenMeta(cfg.tokens, state.q, state.token)} demo={state.demo ? DEMO_FROM : null} onRefresh={() => void (state.demo ? demo(state.token === REFUSED) : run())} />
        )}
      </div>
    </>
  );
}

export function Swap() {
  const { t, locale } = useT();
  const swap = useSwapConfig(locale);
  return (
    <div className="page">
      <h1>
        {t('web.swap.title')} <span className="tag">{t('web.swap.beta')}</span>
      </h1>
      <p className="lede">{t('web.swap.lede')}</p>
      {swap.kind === 'loading' && <p className="note" role="status">…</p>}
      {swap.kind === 'closed' && <p className="note" data-testid="swap-closed">{t('web.swap.unavailable')}</p>}
      {swap.kind === 'error' && <p className="alert tone-danger" role="alert">{t('web.common.offline')}</p>}
      {swap.kind === 'open' && <SwapForm cfg={swap.config} />}
    </div>
  );
}
