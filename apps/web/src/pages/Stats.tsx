// /stats (PRD 4.11, K16): real use only. Counters come from public requests; guarded swaps come from the
// router's events on chain, with the project's own wallets shown apart as internal. Rows known to be the
// project's own runs or a review session are taken out by the API and listed as "Not counted". Nothing is estimated.
import { usageStats, type ApiStats } from '../lib/api';
import { groupInt, shortAddress } from '../lib/format';
import { useT } from '../lib/locale';
import { useFetch } from '../lib/useFetch';

function Swaps({ s }: { s: ApiStats['swaps'] }) {
  const { t } = useT();
  if (s === null) return <p className="muted">{t('web.stats.swapsUnread')}</p>;
  if (!s.deployed) return <p className="muted" data-testid="stats-swaps">{t('web.stats.notDeployed')}</p>;
  return (
    <dl className="stats-grid" data-testid="stats-swaps">
      <div>
        <dt>{t('web.stats.swaps')}</dt>
        <dd className="mono">{groupInt(s.swaps)}</dd>
      </div>
      <div>
        <dt>{t('web.stats.wallets')}</dt>
        <dd className="mono">{groupInt(s.wallets)}</dd>
      </div>
      <div>
        <dt>{t('web.stats.internalSwaps')}</dt>
        <dd className="mono">{groupInt(s.internalSwaps)}</dd>
      </div>
    </dl>
  );
}

function Report({ s }: { s: ApiStats }) {
  const { t, locale } = useT();
  const perDay = new Map<string, number>();
  for (const d of s.daily) perDay.set(d.day, (perDay.get(d.day) ?? 0) + d.n);
  const fmtDay = (day: string) => new Date(day + 'T00:00:00Z').toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return (
    <>
      <p className="muted small" data-testid="stats-since">
        {s.since ? t('web.stats.since', { day: fmtDay(s.since) }) : t('web.stats.nothingYet')}
      </p>
      <section className="status-block" aria-labelledby="stats-requests">
        <h2 id="stats-requests">{t('web.stats.requests')}</h2>
        <dl className="stats-grid" data-testid="stats-counters">
          {Object.entries(s.counters).map(([kind, n]) => (
            <div key={kind}>
              <dt>{t('web.stats.counters.' + kind)}</dt>
              <dd className="mono">{groupInt(n)}</dd>
            </div>
          ))}
          <div>
            <dt>{t('web.stats.uniqueTokens')}</dt>
            <dd className="mono">{groupInt(s.uniqueTokens)}</dd>
          </div>
        </dl>
      </section>
      <section className="status-block" aria-labelledby="stats-swaps-h">
        <h2 id="stats-swaps-h">{t('web.stats.swapsTitle')}</h2>
        <Swaps s={s.swaps} />
      </section>
      {perDay.size > 0 && (
        <section className="status-block" aria-labelledby="stats-days">
          <h2 id="stats-days">{t('web.stats.daily', { days: s.days })}</h2>
          <ul className="status-list" data-testid="stats-daily">
            {[...perDay].map(([day, n]) => (
              <li key={day}>
                <span>{fmtDay(day)}</span>
                <span className="mono">{groupInt(n)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {s.excluded.length > 0 && (
        <section className="status-block" aria-labelledby="stats-not-counted">
          <h2 id="stats-not-counted">{t('web.stats.notCountedTitle')}</h2>
          <p className="small">{t('web.stats.notCounted')}</p>
          <ul className="status-list" data-testid="stats-not-counted">
            {s.excluded.map((e) => (
              <li key={e.day + e.kind}>
                <span className="status-name">
                  {fmtDay(e.day)}, {t('web.stats.counters.' + e.kind)}
                  <br />
                  <span className="muted small">{t('web.stats.reasons.' + e.reason)}</span>
                </span>
                <span className="mono">{groupInt(e.n)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="status-block" aria-labelledby="stats-excluded">
        <h2 id="stats-excluded">{t('web.stats.excludedTitle')}</h2>
        <p className="small">{t('web.stats.excluded')}</p>
        <ul className="stats-wallets small">
          {s.excludes.internalWallets.map((w) => (
            <li key={w} className="mono" title={w}>
              {shortAddress(w)}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export function Stats() {
  const { t, locale } = useT();
  const state = useFetch((lang) => usageStats(lang), locale, 'stats');
  return (
    <div className="page">
      <h1>{t('web.stats.title')}</h1>
      <p className="lede">{t('web.stats.lede')}</p>
      {state.kind === 'loading' && (
        <p className="note" role="status">
          {t('web.stats.loading')}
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
