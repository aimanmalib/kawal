// Compose or paste a transaction (from, to, data, value) and preview it on a fork of QIE mainnet.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { PreviewView } from '../components/PreviewView';
import { ApiError, simulate, type ApiPreview } from '../lib/api';
import { isAddress, isHexData, isQuantity } from '../lib/classify';
import { loadGallery, previewFor, sentDate } from '../lib/homeGallery';
import { useT } from '../lib/locale';
import { useWallet } from '../lib/useWallet';

type Field = 'from' | 'to' | 'data' | 'value';
type Form = Record<Field, string> & { assumeFunded: boolean };

function fromQuery(q: URLSearchParams): Form {
  return { from: q.get('from') ?? '', to: q.get('to') ?? '', data: q.get('data') ?? '', value: q.get('value') ?? '', assumeFunded: false };
}

export function validate(f: Form): Partial<Record<Field, string>> {
  const errors: Partial<Record<Field, string>> = {};
  if (!isAddress(f.from)) errors.from = 'web.tx.errAddress';
  if (f.to.trim() && !isAddress(f.to)) errors.to = 'web.tx.errAddress';
  if (f.data.trim() && !isHexData(f.data)) errors.data = 'web.tx.errData';
  if (f.value.trim() && !isQuantity(f.value)) errors.value = 'web.tx.errValue';
  return errors;
}

export function Tx({ search }: { search: URLSearchParams }) {
  const { t, locale } = useT();
  const wallet = useWallet();
  const [form, setForm] = useState<Form>(() => fromQuery(search));
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'loading' } | { kind: 'done'; p: ApiPreview } | { kind: 'error'; msg: string }>({ kind: 'idle' });
  const resultRef = useRef<HTMLDivElement>(null);
  // Opened from a home page gallery card: show that card's saved answer until the visitor runs a new preview.
  const galleryLabel = search.get('gallery');
  const [saved, setSaved] = useState<string | null>(null);
  const ran = useRef(false);
  const shown = useRef(false);
  useEffect(() => {
    if (!galleryLabel) return;
    let live = true;
    loadGallery().then(
      (g) => {
        const card = g.cards.find((c) => c.label === galleryLabel);
        const p = card && previewFor(card, locale);
        if (!card || !p) return;
        // A change of language swaps the saved answer; once the visitor runs a preview, theirs stays.
        if (!live || ran.current) return;
        setSaved(card.minedAt);
        setState({ kind: 'done', p });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [galleryLabel, locale]);
  // The saved answer sits below the form: bring it into view once it is on the page, as a preview the visitor runs does.
  useEffect(() => {
    if (!saved || shown.current) return;
    shown.current = true;
    const slot = resultRef.current;
    if (!slot) return;
    // Scroll explicitly: focus alone does not scroll when the slot's edge already peeks into view, and the
    // sticky header would cover its first line (WebKit ignores scroll-margin here).
    const header = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
    window.scrollTo(0, slot.getBoundingClientRect().top + window.scrollY - header - 16);
    slot.focus({ preventScroll: true });
  }, [saved]);

  const run = async (e?: FormEvent) => {
    e?.preventDefault();
    const errs = validate(form);
    setErrors(errs);
    const first = Object.keys(errs)[0];
    if (first) {
      document.getElementById('tx-' + first)?.focus();
      return;
    }
    setState({ kind: 'loading' });
    ran.current = true;
    setSaved(null);
    try {
      const p = await simulate({ from: form.from.trim(), to: form.to.trim() || null, data: form.data.trim() || '0x', value: form.value.trim(), assumeFunded: form.assumeFunded }, locale);
      setState({ kind: 'done', p });
      requestAnimationFrame(() => resultRef.current?.focus());
    } catch (err) {
      const msg = err instanceof ApiError && err.message ? err.message : t('web.common.offline');
      setState({ kind: 'error', msg });
    }
  };

  // Opened with run=1 (the ready-made example on /judge and the home page): run it once, straight away. The
  // fields stay editable and the visitor's own run replaces this answer.
  const autoRun = useRef(!galleryLabel && search.get('run') === '1');
  useEffect(() => {
    if (!autoRun.current) return;
    autoRun.current = false;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on the form the query filled in
  }, []);

  const field = (name: Field, multiline = false) => {
    const props = {
      id: 'tx-' + name,
      className: 'input mono',
      value: form[name],
      spellCheck: false,
      autoComplete: 'off',
      autoCapitalize: 'off',
      'aria-invalid': errors[name] ? true : undefined,
      'aria-describedby': errors[name] ? 'tx-' + name + '-err' : 'tx-' + name + '-hint',
    } as const;
    const onChange = (v: string) => setForm((f) => ({ ...f, [name]: v }));
    return (
      <div className="field">
        <label htmlFor={'tx-' + name}>{t('web.tx.' + name)}</label>
        {multiline ? (
          <textarea {...props} rows={4} onChange={(e) => onChange(e.target.value)} />
        ) : (
          <input {...props} onChange={(e) => onChange(e.target.value)} />
        )}
        {errors[name] ? (
          <p id={'tx-' + name + '-err'} className="field-err">
            {t(errors[name])}
          </p>
        ) : (
          <p id={'tx-' + name + '-hint'} className="field-hint">
            {t('web.tx.' + name + 'Hint')}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="page">
      <h1>{t('web.tx.title')}</h1>
      <p className="lede">{t('web.tx.lede')}</p>
      <form className="txform" onSubmit={run} noValidate>
        {field('from')}
        {wallet.account && wallet.account.toLowerCase() !== form.from.trim().toLowerCase() && (
          <button type="button" className="btn btn-text" onClick={() => setForm((f) => ({ ...f, from: wallet.account ?? '' }))}>
            <Icon name="wallet" size={16} />
            {t('web.tx.useWallet')}
          </button>
        )}
        {field('to')}
        {field('data', true)}
        {field('value')}
        <label className="check">
          <input type="checkbox" checked={form.assumeFunded} onChange={(e) => setForm((f) => ({ ...f, assumeFunded: e.target.checked }))} />
          <span>{t('web.tx.assumeFunded')}</span>
        </label>
        <button type="submit" className="btn btn-accent btn-wide" disabled={state.kind === 'loading'} data-testid="run">
          {state.kind === 'loading' ? t('web.tx.running') : t('web.tx.run')}
        </button>
      </form>
      <div ref={resultRef} tabIndex={-1} className="result-slot">
        {state.kind === 'loading' && (
          <p className="note" role="status">
            {t('web.tx.runningLong')}
          </p>
        )}
        {state.kind === 'error' && (
          <p className="alert tone-danger" role="alert">
            {state.msg}
          </p>
        )}
        {state.kind === 'done' && saved && (
          <p className="note" data-testid="gallery-saved">
            {t('web.home.gallery.saved', { date: sentDate(saved, locale) })}
          </p>
        )}
        {state.kind === 'done' && <PreviewView p={state.p} />}
      </div>
    </div>
  );
}
