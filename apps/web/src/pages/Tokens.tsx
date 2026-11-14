// The token board: every QIEDEX token we found, with the last check's verdict when there is one.
import { Icon } from '../components/Icon';
import { Link } from '../components/Link';
import { tokenBoard, type ApiBoardEntry } from '../lib/api';
import { bpsToPercent, groupInt, shortAddress } from '../lib/format';
import { useT } from '../lib/locale';
import { useFetch } from '../lib/useFetch';
import { verdictTone } from './Token';

const iconFor = { ok: 'ok', caution: 'caution', danger: 'danger' } as const;

function Row({ e }: { e: ApiBoardEntry }) {
  const { t } = useT();
  const r = e.report;
  const tone = r ? verdictTone[r.verdict] : null;
  return (
    <li>
      <Link href={'/token/' + e.token} className="board-row">
        <span className="board-sym">
          <span>{r?.symbol ?? shortAddress(e.token)}</span>
          {e.fixture && <span className="tag">{t('web.tokens.fixture')}</span>}
          <span className="mono muted small">{shortAddress(e.token)}</span>
        </span>
        <span className={'board-verdict' + (tone ? ' tone-' + tone : ' muted')}>
          {tone && <Icon name={iconFor[tone]} size={16} />}
          <span>{r ? r.verdictLabel : t('web.tokens.notChecked')}</span>
        </span>
        <span className="board-tax mono">{r?.maxTaxBps != null ? bpsToPercent(r.maxTaxBps) + '%' : '—'}</span>
      </Link>
    </li>
  );
}

export function Tokens() {
  const { t, locale } = useT();
  const state = useFetch((lang) => tokenBoard(lang), locale, 'board');
  const blocks = state.kind === 'done' ? state.data.tokens.map((x) => x.report?.block ?? 0).filter(Boolean) : [];
  return (
    <div className="page">
      <h1>{t('web.tokens.title')}</h1>
      <p className="lede">{t('web.tokens.lede')}</p>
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
          <div className="board-head" aria-hidden="true">
            <span>{t('web.tokens.token')}</span>
            <span>{t('web.tokens.verdict')}</span>
            <span>{t('web.tokens.tax')}</span>
          </div>
          <ul className="board" data-testid="board">
            {state.data.tokens.map((e) => (
              <Row key={e.token} e={e} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
