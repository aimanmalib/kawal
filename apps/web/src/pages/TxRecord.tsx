// A transaction that is already on QIE mainnet, read back by its hash: outcome, who called what, the fee, and the
// token transfers and approvals its events record. Names and symbols from the chain are shown as plain text.
import { Icon } from '../components/Icon';
import { Link, Outbound } from '../components/Link';
import { txRecord, type ApiTxRecord } from '../lib/api';
import { chain, explorerAddress, explorerBlock, explorerTx } from '../lib/chain';
import { formatUnits, groupInt, shortAddress } from '../lib/format';
import { useT } from '../lib/locale';
import { useFetch } from '../lib/useFetch';

function Addr({ a, names }: { a: string; names: Record<string, string> }) {
  const name = names[a.toLowerCase()];
  return (
    <Outbound href={explorerAddress(a)} className="addr">
      {name ? <span>{name}</span> : <span className="mono">{shortAddress(a)}</span>}
    </Outbound>
  );
}

const amount = (raw: string, decimals: number | null) => (decimals === null ? raw : formatUnits(raw, decimals));
const argText = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

const OUTCOME = {
  success: { cls: 'outcome outcome-ok', icon: 'ok', key: 'web.txRecord.success' },
  reverted: { cls: 'outcome outcome-fail', icon: 'danger', key: 'web.txRecord.reverted' },
  pending: { cls: 'outcome', icon: 'info', key: 'web.txRecord.pending' },
} as const;

function Record({ r }: { r: ApiTxRecord }) {
  const { t } = useT();
  const o = OUTCOME[r.status];
  return (
    <article className="result" data-testid="tx-record">
      <header className={o.cls}>
        <Icon name={o.icon} size={22} />
        <h2>{t(o.key)}</h2>
        {r.block !== null && (
          <Outbound href={explorerBlock(r.block)} className="stamp">
            {t('web.common.atBlock', { block: groupInt(r.block) })}
          </Outbound>
        )}
      </header>

      <dl className="kv">
        <div className="kv-row">
          <dt>{t('web.tx.from')}</dt>
          <dd>
            <Addr a={r.from} names={r.names} />
          </dd>
        </div>
        <div className="kv-row">
          <dt>{r.to ? t('web.tx.to') : t('web.txRecord.created')}</dt>
          <dd>{r.to ? <Addr a={r.to} names={r.names} /> : r.contractCreated ? <Addr a={r.contractCreated} names={r.names} /> : '—'}</dd>
        </div>
        <div className="kv-row">
          <dt>{t('web.txRecord.function')}</dt>
          <dd className="mono wrap">
            {r.call ? `${r.call.name}(${r.call.args.map(argText).join(', ')})` : (r.selector ?? t('web.txRecord.plainTransfer'))}
          </dd>
        </div>
        <div className="kv-row">
          <dt>{t('web.txRecord.value')}</dt>
          <dd className="mono">
            {formatUnits(r.value, chain.native.decimals)} {chain.native.symbol}
          </dd>
        </div>
        {r.fee !== null && (
          <div className="kv-row">
            <dt>{t('web.txRecord.fee')}</dt>
            <dd className="mono">
              {formatUnits(r.fee, chain.native.decimals)} {chain.native.symbol}
            </dd>
          </div>
        )}
      </dl>

      <section aria-labelledby="tr-moves">
        <h2 id="tr-moves" className="sec">{t('web.txRecord.transfers')}</h2>
        {r.transfers.length === 0 ? (
          <p className="note">{t('web.txRecord.noTransfers')}</p>
        ) : (
          <ul className="plain">
            {r.transfers.map((m, i) => (
              <li key={i}>
                <span className="mono">{amount(m.amount, m.decimals)}</span> <Addr a={m.token} names={r.names} /> {t('web.txRecord.fromTo')}{' '}
                <Addr a={m.from} names={r.names} /> → <Addr a={m.to} names={r.names} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {r.approvals.length > 0 && (
        <section aria-labelledby="tr-appr">
          <h2 id="tr-appr" className="sec">{t('web.preview.approvals')}</h2>
          <ul className="plain">
            {r.approvals.map((a, i) => (
              <li key={i} className={a.unlimited ? 'tone-caution' : undefined}>
                <Addr a={a.owner} names={r.names} />{' '}
                {a.unlimited ? t('web.txRecord.approvedUnlimited') : t('web.txRecord.approved', { amount: amount(a.amount, a.decimals) })}{' '}
                <Addr a={a.spender} names={r.names} /> · <Addr a={a.token} names={r.names} />
              </li>
            ))}
          </ul>
          <p className="note">
            <Link href={'/approvals/' + r.from}>{t('web.txRecord.reviewApprovals')}</Link>
          </p>
        </section>
      )}

      {r.events.length > 0 && (
        <details className="calls">
          <summary>
            <Icon name="chevron" size={16} />
            {t('web.txRecord.events', { count: r.events.length + r.eventsOmitted })}
          </summary>
          <ol className="tree">
            {r.events.map((e, i) => (
              <li key={i}>
                <Addr a={e.address} names={r.names} /> <span className="mono">{e.name ?? t('web.txRecord.unknownEvent')}</span>
              </li>
            ))}
          </ol>
          {r.eventsOmitted > 0 && <p className="note">{t('web.txRecord.omitted', { count: r.eventsOmitted })}</p>}
        </details>
      )}
    </article>
  );
}

export function TxRecord({ hash }: { hash: string }) {
  const { t, locale } = useT();
  const state = useFetch((lang) => txRecord(hash, lang), locale, hash);
  return (
    <div className="page">
      <h1>{t('web.txRecord.title')}</h1>
      <p className="lede">{t('web.txRecord.lede')}</p>
      <p className="mono wrap">
        <Outbound href={explorerTx(hash)}>{hash}</Outbound>
      </p>
      {state.kind === 'loading' && (
        <p className="note" role="status">
          {t('web.txRecord.loading')}
        </p>
      )}
      {state.kind === 'error' && (
        <p className="alert tone-danger" role="alert">
          {state.msg || t('web.common.offline')}
        </p>
      )}
      {state.kind === 'done' && <Record r={state.data} />}
    </div>
  );
}
