// The token board: every QIEDEX token we found, with its last check's verdict and when that check ran.
import { useState } from 'react';
import { Icon } from '../components/Icon';
import { Link, Outbound } from '../components/Link';
import { tokenBoard, type ApiBoardEntry } from '../lib/api';
import { ageParts, bpsToPercent, groupInt, shortAddress } from '../lib/format';
import { useT } from '../lib/locale';
import { explorerTx } from '../lib/chain';
import { useFetch } from '../lib/useFetch';
import { verdictTone } from './Token';

const iconFor = { ok: 'ok', caution: 'caution', danger: 'danger' } as const;

function CheckedAgo({ at, now }: { at: number; now: number }) {
  const { t } = useT();
  const a = ageParts(Math.max(0, (now - at) / 1000));
  return (
    <time className="board-when" dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>
      {t('web.tokens.checkedAgo.' + a.unit, { n: a.n })}
    </time>
  );
}

function Row({ e, now }: { e: ApiBoardEntry; now: number }) {
  const { t } = useT();
  const r = e.report;
  const tone = r ? verdictTone[r.verdict] : null;
  const name = r?.name && r.name !== r.symbol ? r.name : null;
  return (
    <li>
      <Link href={'/token/' + e.token} className="board-row">
        <span className="board-sym">
          <span>{r?.symbol ?? shortAddress(e.token)}</span>
          {name && <span className="board-name">{name}</span>}
          {e.fixture && <span className="tag">{t('web.tokens.fixture')}</span>}
          <span className="mono muted small">{shortAddress(e.token)}</span>
        </span>
        <span className={'board-verdict' + (tone ? ' tone-' + tone : ' muted')}>
          {tone && <Icon name={iconFor[tone]} size={16} />}
          <span>{r ? r.verdictLabel : t('web.tokens.notChecked')}</span>
          {r?.checkedAt != null && <CheckedAgo at={r.checkedAt} now={now} />}
          {e.attested && <span className="board-when">{t('web.tokens.attested', { block: groupInt(e.attested.block) })}</span>}
        </span>
        <span className="board-tax mono">{r?.maxTaxBps != null ? bpsToPercent(r.maxTaxBps) + '%' : '—'}</span>
      </Link>
    </li>
  );
}

export function Tokens() {
  const { t, locale } = useT();
  const state = useFetch((lang) => tokenBoard(lang), locale, 'board');
  // The moment the page opened: every row's age is measured from the same instant.
  const [now] = useState(Date.now);
  const blocks = state.kind === 'done' ? state.data.tokens.map((x) => x.report?.block ?? 0).filter(Boolean) : [];
  return (
    <div className="page">
      <h1>{t('web.tokens.title')}</h1>
      <p className="lede">{t('web.tokens.lede')}</p>
      {state.kind === 'done' && state.data.refreshHours != null && <p className="muted small">{t('web.tokens.refresh', { hours: state.data.refreshHours })}</p>}
      {state.kind === 'loading' && (
        <p className="note" role="status">
          {t('web.tokens.loading')}
        </p>
      )}
      {state.kind === 'error' && (
        <p className="alert tone-danger" role="alert">
          {state.msg || t('web.common.offline')}
        </p>
      )}
      {state.kind === 'done' && (
        <>
          <p className="muted small" data-testid="board-count">
            {t('web.tokens.count', { count: state.data.tokens.length })}
            {blocks.length > 0 && ' · ' + t('web.tokens.latestBlock', { block: groupInt(Math.max(...blocks)) })}
          </p>
          {state.data.attestations?.last && (
            <p className="attested muted small" data-testid="board-attested">
              <span>{t('web.tokens.onChain', { count: state.data.attestations.count, batches: state.data.attestations.batches })}</span>
              <Outbound href={explorerTx(state.data.attestations.last.tx)} className="stamp">
                {t('web.tokens.latestAttest', { block: groupInt(state.data.attestations.last.block) })}
              </Outbound>
            </p>
          )}
          <div className="board-head" aria-hidden="true">
            <span>{t('web.tokens.token')}</span>
            <span>{t('web.tokens.verdict')}</span>
            <span>{t('web.tokens.tax')}</span>
          </div>
          <ul className="board" data-testid="board">
            {state.data.tokens.map((e) => (
              <Row key={e.token} e={e} now={now} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
