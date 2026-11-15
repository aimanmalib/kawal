// QIELend health (PRD 4.9): paste an address or a `.qie` name and see supplies, borrows, the health factor,
// the QIE price that would trigger liquidation, and a slider for "if QIE moves X%" worked out in the browser.
// Read only: Kawal builds no QIELend transaction.
import { useId, useState } from 'react';
import { Icon } from '../components/Icon';
import { Outbound } from '../components/Link';
import { OwnerSearch } from '../components/OwnerSearch';
import { lend, type ApiLend } from '../lib/api';
import { explorerAddress, explorerBlock } from '../lib/chain';
import { formatUnits, groupInt, usd } from '../lib/format';
import { healthIfQieMoves, healthTone } from '../lib/lend';
import { useT } from '../lib/locale';
import { useFetch } from '../lib/useFetch';

const fmtHealth = (h: number | null, none: string) => (h === null ? none : h >= 100 ? '≥ 100' : h.toFixed(2));

/** Levels are never colour alone (DESIGN.md): a caution or danger health carries its shape icon and a written label. */
function HealthLevel({ tone, line }: { tone: ReturnType<typeof healthTone>; line: number }) {
  const { t } = useT();
  if (tone === 'ok') return null;
  return (
    <span className="lend-level" data-testid={`lend-level-${tone}`}>
      <Icon name={tone} />
      <span>{t(tone === 'danger' ? 'web.lend.levelDanger' : 'web.lend.levelCaution', { line: line.toFixed(2) })}</span>
    </span>
  );
}

function Slider({ r }: { r: ApiLend }) {
  const { t } = useT();
  const id = useId();
  const [pct, setPct] = useState(0);
  const health = healthIfQieMoves(r.scenario, pct);
  const tone = healthTone(health, r.healthAlertBelow);
  const price = r.qiePriceUsd === null ? null : r.qiePriceUsd * (1 + pct / 100);
  const signedPct = (pct > 0 ? '+' : pct < 0 ? '−' : '') + Math.abs(pct);
  return (
    <section className="lend-slider" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>{t('web.lend.whatIf')}</h2>
      <label htmlFor={id} className="lend-slider-label">
        {t('web.lend.ifQie', { pct: signedPct })}
      </label>
      <input
        id={id}
        type="range"
        min={r.slider.minPct}
        max={r.slider.maxPct}
        step={r.slider.stepPct}
        value={pct}
        onChange={(e) => setPct(Number(e.target.value))}
        aria-valuetext={t('web.lend.ifQie', { pct: signedPct })}
        data-testid="lend-slider"
      />
      <p className={`lend-slider-out tone-${tone}`} aria-live="polite" data-testid="lend-slider-out">
        {price !== null && <span className="mono">{t('web.lend.qieAt', { price: usd(price) })}</span>}
        <span>
          {t('web.lend.healthBecomes')} <strong className="mono">{fmtHealth(health, t('web.lend.noBorrow'))}</strong>
        </span>
        <HealthLevel tone={tone} line={r.healthAlertBelow} />
      </p>
    </section>
  );
}

function Markets({ r }: { r: ApiLend }) {
  const { t } = useT();
  const rows = r.markets.filter((m) => m.supplied !== '0' || m.borrowed !== '0');
  return (
    <ul className="lend-markets" data-testid="lend-markets">
      {rows.map((m) => (
        <li key={m.market} className="lend-market">
          <p className="lend-market-head">
            <Outbound href={explorerAddress(m.market)} className="lend-symbol">
              {m.symbol}
            </Outbound>
            <span className={m.entered ? 'tag' : 'tag lend-tag-off'}>{t(m.entered ? 'web.lend.collateral' : 'web.lend.notCollateral')}</span>
          </p>
          <dl className="lend-kv">
            {m.supplied !== '0' && (
              <div>
                <dt>{t('web.lend.supplied')}</dt>
                <dd className="mono">
                  {formatUnits(m.supplied, m.decimals, 4)}
                  {m.suppliedUsd !== null && <span className="sub">{usd(m.suppliedUsd)}</span>}
                </dd>
              </div>
            )}
            {m.borrowed !== '0' && (
              <div>
                <dt>{t('web.lend.borrowed')}</dt>
                <dd className="mono">
                  {formatUnits(m.borrowed, m.decimals, 4)}
                  {m.borrowedUsd !== null && <span className="sub">{usd(m.borrowedUsd)}</span>}
                </dd>
              </div>
            )}
            <div>
              <dt>{t('web.lend.factor')}</dt>
              <dd className="mono">{(m.collateralFactorBps / 100).toFixed(0)}%</dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  );
}

function Report({ r }: { r: ApiLend }) {
  const { t } = useT();
  const tone = healthTone(r.health, r.healthAlertBelow);
  const borrowing = r.borrowedUsd > 0;
  return (
    <article className="result" data-testid="lend-report">
      <header className="approvals-head">
        {r.name && <p className="approvals-name">{t('web.approvals.nameNote', { name: r.name })}</p>}
        <Outbound href={explorerAddress(r.account)} className="addr mono wrap">
          <span data-testid="lend-account">{r.account}</span>
        </Outbound>
        <p className="muted small">
          <Outbound href={explorerBlock(r.block)} className="stamp">
            {t('web.common.atBlock', { block: groupInt(r.block) })}
          </Outbound>
        </p>
      </header>
      {!r.active && (
        <p className="calm" data-testid="lend-none">
          <Icon name="ok" />
          <span>{t('web.lend.none')}</span>
        </p>
      )}
      {r.active && (
        <>
          <dl className="lend-summary">
            <div className={`lend-health tone-${tone}`}>
              <dt>{t('web.lend.health')}</dt>
              <dd className="mono" data-testid="lend-health">
                {fmtHealth(r.health, t('web.lend.noBorrow'))}
              </dd>
              <dd>
                <HealthLevel tone={tone} line={r.healthAlertBelow} />
              </dd>
            </div>
            <div>
              <dt>{t('web.lend.totalSupplied')}</dt>
              <dd className="mono">{usd(r.suppliedUsd)}</dd>
            </div>
            <div>
              <dt>{t('web.lend.totalBorrowed')}</dt>
              <dd className="mono">{usd(r.borrowedUsd)}</dd>
            </div>
            <div>
              <dt>{t('web.lend.limit')}</dt>
              <dd className="mono">{usd(r.collateralUsd)}</dd>
            </div>
          </dl>
          {r.shortfallUsd !== null && r.shortfallUsd > 0 && (
            <p className="alert tone-danger" role="alert">
              {t('web.lend.shortfall', { amount: usd(r.shortfallUsd) })}
            </p>
          )}
          {borrowing && r.qiePriceUsd !== null && (
            <p className="lend-liq" data-testid="lend-liq">
              {r.liquidationQiePrice === null
                ? t('web.lend.liqNone', { price: usd(r.qiePriceUsd) })
                : t(r.liquidationQiePrice < r.qiePriceUsd ? 'web.lend.liqDown' : 'web.lend.liqUp', {
                    price: usd(r.liquidationQiePrice),
                    now: usd(r.qiePriceUsd),
                  })}
            </p>
          )}
          <Markets r={r} />
          {borrowing && !r.partial && <Slider r={r} />}
          {r.partial && <p className="tone-caution small">{t('web.lend.partial')}</p>}
        </>
      )}
      <p className="muted small">{t('web.lend.source', { line: r.healthAlertBelow.toFixed(2) })}</p>
    </article>
  );
}

function Loaded({ owner }: { owner: string }) {
  const { t, locale } = useT();
  const state = useFetch((lang) => lend(owner, lang), locale, owner);
  if (state.kind === 'loading') {
    return (
      <p className="note" role="status">
        {t('web.lend.loading')}
      </p>
    );
  }
  if (state.kind === 'error') {
    return (
      <p className="alert tone-danger" role="alert">
        {state.msg || t('web.common.offline')}
      </p>
    );
  }
  return <Report r={state.data} />;
}

export function Lend({ owner }: { owner: string | null }) {
  const { t } = useT();
  return (
    <div className="page">
      <h1 className="display">{t('web.lend.title')}</h1>
      <p className="lede">{t('web.lend.lede')}</p>
      <OwnerSearch ns="lend" initial={owner ?? ''} />
      {owner && <Loaded owner={owner} />}
    </div>
  );
}
