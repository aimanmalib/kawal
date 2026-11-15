// Watch (PRD 4.8): subscribe an address (or name) without an account, optionally with a signed webhook;
// see its alerts and the market-wide feed; stop a watch with its delete token. The token and the webhook
// secret are shown once, right after creation, and never stored by the page.
import { useState, type FormEvent } from 'react';
import limits from '../../../../config/limits.json';
import { Icon } from '../components/Icon';
import { Outbound } from '../components/Link';
import { ApiError, createWatch, stopWatch, watchFeed, type ApiFeedItem, type ApiWatch } from '../lib/api';
import { chain, explorerAddress, explorerBlock } from '../lib/chain';
import { classify } from '../lib/classify';
import { groupInt } from '../lib/format';
import { useT } from '../lib/locale';
import { useFetch } from '../lib/useFetch';

const lim = limits.watch;

function FeedList({ items, empty }: { items: ApiFeedItem[]; empty: string }) {
  if (items.length === 0) return <p className="muted small">{empty}</p>;
  return (
    <ul className="feed" data-testid="feed-list">
      {items.map((i) => (
        <li key={i.id} className={'feed-item tone-' + i.level}>
          <span className="feed-code mono">{i.code}</span>
          <span className="feed-title">{i.title}</span>
          <Outbound href={i.tx ? i.link : explorerBlock(i.block)} className="stamp small">
            #{groupInt(i.block)}
          </Outbound>
        </li>
      ))}
    </ul>
  );
}

function Feed({ id, empty }: { id: string; empty: string }) {
  const { t, locale } = useT();
  const state = useFetch((lang) => watchFeed(id, lang), locale, id);
  if (state.kind === 'loading') return <p className="muted small" role="status">…</p>;
  if (state.kind === 'error') return <p className="alert tone-danger" role="alert">{state.msg || t('web.common.offline')}</p>;
  return <FeedList items={state.data.items} empty={empty} />;
}

function Secret({ label, value, testid }: { label: string; value: string; testid: string }) {
  return (
    <div className="kv-row">
      <dt>{label}</dt>
      <dd className="mono wrap" data-testid={testid}>
        {value}
      </dd>
    </div>
  );
}

function Created({ w }: { w: ApiWatch }) {
  const { t } = useT();
  return (
    <article className="result" data-testid="watch-created">
      <h2>
        {t('web.watch.watching')} {w.name && <span className="mono">{w.name}</span>}{' '}
        <Outbound href={explorerAddress(w.address)} className="addr mono wrap">
          {w.address}
        </Outbound>
      </h2>
      <p className="alert tone-caution" role="note">
        <Icon name="caution" />
        <span>{t('web.watch.once')}</span>
      </p>
      <dl className="kv">
        <Secret label={t('web.watch.id')} value={w.id} testid="watch-id" />
        <Secret label={t('web.watch.token')} value={w.token} testid="watch-token" />
        {w.webhook && <Secret label={t('web.watch.secret')} value={w.webhook.secret} testid="watch-secret" />}
        {w.webhook && <Secret label={t('web.watch.signature')} value={w.webhook.signature} testid="watch-signature" />}
      </dl>
      <p className="watch-links">
        <a href={w.feeds.json}>{t('web.watch.feedJson')}</a>
        <a href={w.feeds.atom}>{t('web.watch.feedAtom')}</a>
      </p>
      <h3>{t('web.watch.alerts')}</h3>
      <Feed id={w.id} empty={t('web.watch.noAlerts', { seconds: Math.round(lim.pollMs / 1000) })} />
    </article>
  );
}

function Subscribe({ onCreated }: { onCreated: (w: ApiWatch) => void }) {
  const { t, locale } = useT();
  const [address, setAddress] = useState('');
  const [webhook, setWebhook] = useState('');
  const [err, setErr] = useState<{ field: 'address' | 'webhook'; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = classify(address, chain.tld);
    if (input.kind !== 'address' && input.kind !== 'name') {
      setErr({ field: 'address', msg: t('web.watch.invalid', { tld: chain.tld }) });
      document.getElementById('watch-address')?.focus();
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      onCreated(await createWatch({ address: input.value, webhook: webhook.trim() }, locale));
    } catch (x) {
      const msg = x instanceof ApiError && x.message ? x.message : t('web.common.offline');
      setErr({ field: webhook.trim() && x instanceof ApiError && x.status === 400 && !/0x/.test(msg) ? 'webhook' : 'address', msg });
    } finally {
      setBusy(false);
    }
  };
  const field = (name: 'address' | 'webhook', label: string, hint: string, type: string) => (
    <div className="field">
      <label htmlFor={'watch-' + name}>{label}</label>
      <input
        id={'watch-' + name}
        className={'input' + (name === 'address' ? ' mono' : '')}
        type={type}
        inputMode={name === 'webhook' ? 'url' : undefined}
        value={name === 'address' ? address : webhook}
        onChange={(e) => {
          (name === 'address' ? setAddress : setWebhook)(e.target.value);
          setErr(null);
        }}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        aria-invalid={err?.field === name || undefined}
        aria-describedby={'watch-' + name + (err?.field === name ? '-err' : '-hint')}
      />
      {err?.field === name ? (
        <p id={'watch-' + name + '-err'} className="field-err" role="alert">
          {err.msg}
        </p>
      ) : (
        <p id={'watch-' + name + '-hint'} className="field-hint">
          {hint}
        </p>
      )}
    </div>
  );
  return (
    <form className="txform" onSubmit={submit} noValidate>
      {field('address', t('web.watch.address'), t('web.watch.addressHint', { tld: chain.tld }), 'text')}
      {field('webhook', t('web.watch.webhook'), t('web.watch.webhookHint'), 'url')}
      <div>
        <button type="submit" className="btn btn-accent" disabled={busy}>
          {busy ? t('web.watch.creating') : t('web.watch.start')}
          <Icon name="arrow" />
        </button>
      </div>
    </form>
  );
}

function Stop() {
  const { t, locale } = useT();
  const [id, setId] = useState('');
  const [token, setToken] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState('busy');
    try {
      await stopWatch(id.trim(), token.trim(), locale);
      setState('done');
    } catch {
      setState('failed');
    }
  };
  return (
    <section className="watch-stop" aria-labelledby="watch-stop-h">
      <h2 id="watch-stop-h">
        {t('web.watch.stop')}
      </h2>
      <p className="muted small">{t('web.watch.stopHint')}</p>
      <form className="watch-stop-form" onSubmit={submit}>
        <label className="sr-only" htmlFor="watch-stop-id">
          {t('web.watch.id')}
        </label>
        <input id="watch-stop-id" className="input mono" placeholder={t('web.watch.id')} value={id} onChange={(e) => setId(e.target.value)} autoComplete="off" spellCheck={false} />
        <label className="sr-only" htmlFor="watch-stop-token">
          {t('web.watch.token')}
        </label>
        <input id="watch-stop-token" className="input mono" placeholder={t('web.watch.token')} value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} />
        <button type="submit" className="btn btn-quiet" disabled={state === 'busy' || !id.trim() || !token.trim()}>
          {t('web.watch.stopButton')}
        </button>
      </form>
      {state === 'done' && <p className="calm" role="status"><Icon name="ok" /><span>{t('web.watch.stopped')}</span></p>}
      {state === 'failed' && <p className="field-err" role="alert">{t('web.watch.stopFailed')}</p>}
    </section>
  );
}

export function Watch() {
  const { t } = useT();
  const [created, setCreated] = useState<ApiWatch | null>(null);
  return (
    <div className="page">
      <h1 className="display">{t('web.watch.title')}</h1>
      <p className="lede">{t('web.watch.lede')}</p>
      <ul className="watch-kinds small">
        <li><span className="mono">A1</span> {t('web.watch.kindA1')}</li>
        <li><span className="mono">A2</span> {t('web.watch.kindA2')}</li>
        <li><span className="mono">A3</span> {t('web.watch.kindA3', { limit: lim.lendHealthMin.toFixed(2), minutes: Math.round(lim.marketPollMs / 60_000) })}</li>
        <li><span className="mono">A4</span> {t('web.watch.kindA4', { minutes: Math.round(lim.marketPollMs / 60_000) })}</li>
      </ul>
      {created ? <Created w={created} /> : <Subscribe onCreated={setCreated} />}
      <section className="watch-market" aria-labelledby="watch-market-h">
        <h2 id="watch-market-h">
          {t('web.watch.market')}
        </h2>
        <p className="muted small">{t('web.watch.marketLede', { pct: lim.oracleDevBps / 100, hours: Math.round(lim.oracleMaxAgeSeconds / 3600) })}</p>
        <Feed id="global" empty={t('web.watch.noMarket')} />
      </section>
      <Stop />
    </div>
  );
}
