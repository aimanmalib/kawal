// /status (PRD 4.11): what the network looks like from Kawal right now. Facts in a neutral voice: no colours
// for good or bad, only the numbers and the line the watcher itself uses.
import { networkStatus, type ApiStatus } from '../lib/api';
import { explorerBlock } from '../lib/chain';
import { ageParts, groupInt, usd } from '../lib/format';
import { useT } from '../lib/locale';
import { useFetch } from '../lib/useFetch';
import { Outbound } from '../components/Link';

function Age({ seconds }: { seconds: number }) {
  const { t } = useT();
  const a = ageParts(seconds);
  return <>{t('web.status.' + a.unit, { n: a.n })}</>;
}

function Report({ s }: { s: ApiStatus }) {
  const { t, locale } = useT();
  const maxHours = Math.round(s.limits.oracleMaxAgeSeconds / 3600);
  const diff = s.qie.diffBps;
  return (
    <>
      <section className="status-block" aria-labelledby="status-rpc">
        <h2 id="status-rpc">{t('web.status.rpc')}</h2>
        <ul className="status-list" data-testid="status-rpc">
          {s.endpoints.map((e) => (
            <li key={e.host}>
              <span className="mono status-name">{e.host}</span>
              {e.height === null ? (
                <span className="muted">{t('web.status.noAnswer')}</span>
              ) : (
                <span className="status-vals">
                  <span>{t('web.status.height', { block: groupInt(e.height) })}</span>
                  <span className="mono">{t('web.status.latency', { ms: groupInt(e.latencyMs ?? 0) })}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section className="status-block" aria-labelledby="status-feeds">
        <h2 id="status-feeds">{t('web.status.feeds')}</h2>
        <p className="muted small">{t('web.status.feedsLede', { hours: maxHours })}</p>
        <ul className="status-list" data-testid="status-feeds">
          {s.feeds.map((f) => (
            <li key={f.feed}>
              <span className="mono status-name">{f.feed}</span>
              {f.ageSeconds === null ? (
                <span className="muted">{t('web.status.unread')}</span>
              ) : (
                <span className="status-vals">
                  <span>
                    {t('web.status.updated')} <Age seconds={f.ageSeconds} />
                  </span>
                  {f.ageSeconds > s.limits.oracleMaxAgeSeconds && <span className="tag">{t('web.status.pastLine', { hours: maxHours })}</span>}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section className="status-block" aria-labelledby="status-qie">
        <h2 id="status-qie">{t('web.status.qie')}</h2>
        <dl className="status-prices" data-testid="status-qie">
          <div>
            <dt>{t('web.status.oracle')}</dt>
            <dd className="mono">{s.qie.oracle === null ? '—' : usd(s.qie.oracle)}</dd>
          </div>
          <div>
            <dt>{t('web.status.dex')}</dt>
            <dd className="mono">{s.qie.dex === null ? '—' : usd(s.qie.dex)}</dd>
          </div>
          <div>
            <dt>{t('web.status.diff')}</dt>
            <dd className="mono" data-testid="status-diff">
              {diff === null ? '—' : (diff > 0 ? '+' : diff < 0 ? '−' : '') + (Math.abs(diff) / 100).toFixed(2) + '%'}
            </dd>
          </div>
        </dl>
        <p className="muted small">{t('web.status.diffLede', { pct: (s.limits.oracleDevBps / 100).toFixed(0) })}</p>
      </section>
      <p className="muted small" data-testid="status-when">
        {s.block !== null && (
          <>
            {t('web.status.atBlock')} <Outbound href={explorerBlock(s.block)}>{groupInt(s.block)}</Outbound> ·{' '}
          </>
        )}
        {new Date(s.checkedAt).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })} · {t('web.status.cadence', { seconds: s.limits.cacheSeconds })}
      </p>
    </>
  );
}

export function Status() {
  const { t, locale } = useT();
  const state = useFetch((lang) => networkStatus(lang), locale, 'status');
  return (
    <div className="page">
      <h1>{t('web.status.title')}</h1>
      <p className="lede">{t('web.status.lede')}</p>
      {state.kind === 'loading' && (
        <p className="note" role="status">
          {t('web.status.loading')}
        </p>
      )}
      {state.kind === 'error' && (
        <p className="alert tone-danger" role="alert">
          {state.msg || t('web.common.offline')}
        </p>
      )}
      {state.kind === 'done' && <Report s={state.data} />}
    </div>
  );
}
