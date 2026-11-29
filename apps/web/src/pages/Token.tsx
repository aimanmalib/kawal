// Token check (PRD 4.6): verdict, the measured buy / transfer / sell round trip, and static facts, all at block N.
import { ChainRead } from '../components/ChainRead';
import { Icon, type IconName } from '../components/Icon';
import { Link, Outbound } from '../components/Link';
import { ShareReport } from '../components/ShareReport';
import { tokenReport, type ApiAttestation, type ApiLeg, type ApiTokenReport } from '../lib/api';
import { kindOf } from '../lib/code';
import { explorerAddress, explorerBlock, explorerTx } from '../lib/chain';
import { bpsToPercent, formatUnits, groupInt, shortAddress } from '../lib/format';
import { useT } from '../lib/locale';
import { useFetch } from '../lib/useFetch';

export const verdictTone = { 1: 'ok', 2: 'caution', 3: 'danger' } as const;
const toneIcon: Record<string, IconName> = { ok: 'ok', caution: 'caution', danger: 'danger' };

function LegRow({ name, leg }: { name: string; leg: ApiLeg | null }) {
  const { t } = useT();
  return (
    <tr>
      <th scope="row">{t('web.token.leg.' + name)}</th>
      <td>{leg === null ? <span className="muted">{t('web.token.notRun')}</span> : leg.ok ? t('web.token.legOk') : <span className="tone-danger">{t('web.token.legFailed')}</span>}</td>
      <td className="num mono">{leg?.taxBps == null ? '—' : bpsToPercent(leg.taxBps) + '%'}</td>
    </tr>
  );
}

/** Where this token's verdict stands on chain: the attestation transaction, and its verdict when it is older. */
function OnChain({ r, a }: { r: ApiTokenReport; a: ApiAttestation | null }) {
  const { t } = useT();
  if (!a) return <p className="attested muted small">{t('web.token.attestedNone')}</p>;
  const older = a.reportHash.toLowerCase() !== r.reportHash.toLowerCase();
  return (
    <p className="attested" data-testid="attested">
      <Outbound href={explorerTx(a.tx)} className="stamp">
        {t('web.token.attested', { block: groupInt(a.block) })}
      </Outbound>
      {older && <span className="muted small">{t('web.token.attestedThen', { label: a.verdictLabel, block: groupInt(a.reportBlock) })}</span>}
    </p>
  );
}

function Report({ r }: { r: ApiTokenReport }) {
  const { t } = useT();
  const tone = verdictTone[r.verdict];
  const f = r.facts;
  const title = f.symbol ?? shortAddress(r.token);
  return (
    <article className="result" data-testid="token-report">
      <header className="token-head">
        <h1 className="token-name">
          <span>{title}</span>
          {f.name && <span className="token-sub">{f.name}</span>}
        </h1>
        <Outbound href={explorerAddress(r.token)} className="addr mono wrap">
          {r.token}
        </Outbound>
        <ShareReport token={r.token} symbol={title} />
      </header>
      <section className={'verdict tone-' + tone} aria-labelledby="verdict-h">
        <Icon name={toneIcon[tone] ?? 'info'} size={26} />
        <div>
          <h2 id="verdict-h">{r.verdictLabel}</h2>
          {r.reasons.length > 0 && (
            <ul className="reasons">
              {r.reasons.map((x) => (
                <li key={x.code}>{x.text}</li>
              ))}
            </ul>
          )}
        </div>
        <Outbound href={explorerBlock(r.block)} className="stamp">
          {t('web.common.atBlock', { block: groupInt(r.block) })}
        </Outbound>
      </section>
      {r.attestation !== undefined && <OnChain r={r} a={r.attestation} />}
      <ChainRead r={r} />

      {r.trip && (
        <section aria-labelledby="trip-h">
          <h2 id="trip-h" className="sec">{t('web.token.trip')}</h2>
          <p className="muted small">{t('web.token.tripHow')}</p>
          <table className="ledger">
            <thead>
              <tr>
                <th scope="col">{t('web.token.step')}</th>
                <th scope="col">{t('web.token.result')}</th>
                <th scope="col" className="num">{t('web.token.tax')}</th>
              </tr>
            </thead>
            <tbody>
              <LegRow name="buy" leg={r.trip.buy} />
              <LegRow name="transfer" leg={r.trip.transfer} />
              <LegRow name="sell" leg={r.trip.sell} />
            </tbody>
          </table>
        </section>
      )}

      <section aria-labelledby="facts-h">
        <h2 id="facts-h" className="sec">{t('web.token.facts')}</h2>
        <dl className="facts">
          <dt>{t('web.token.verified')}</dt>
          <dd>{f.verified === null ? '—' : t(f.verified ? 'web.common.yes' : 'web.common.no')}</dd>
          <dt>{t('web.token.supply')}</dt>
          <dd className="mono">{f.totalSupply && f.decimals !== null ? formatUnits(f.totalSupply, f.decimals, 2) : '—'}</dd>
          <dt>{t('web.token.owner')}</dt>
          <dd>{f.owner ? <Outbound href={explorerAddress(f.owner)} className="addr mono">{shortAddress(f.owner)}</Outbound> : t('web.token.noOwner')}</dd>
          {f.topHolders && f.topHolders[0] && (
            <>
              <dt>{t('web.token.topHolder')}</dt>
              <dd className="mono">
                {bpsToPercent(f.topHolders[0].bps)}% · <Outbound href={explorerAddress(f.topHolders[0].address)} className="addr">{shortAddress(f.topHolders[0].address)}</Outbound>
              </dd>
            </>
          )}
          {f.lpBurnedBps !== null && (
            <>
              <dt>{t('web.token.lpBurned')}</dt>
              <dd className="mono">{bpsToPercent(f.lpBurnedBps)}%</dd>
            </>
          )}
        </dl>
      </section>
      <p className="hash">
        <span>{t('web.token.reportHash')}</span> <code className="mono wrap">{r.reportHash}</code>
      </p>
    </article>
  );
}

/** A wallet address pasted where a token was expected: say so, and offer what Kawal shows for a wallet. */
function WalletNote({ address }: { address: string }) {
  const { t } = useT();
  return (
    <article className="result" data-testid="token-wallet">
      <h1>{t('web.token.wallet.title')}</h1>
      <p className="mono wrap">{address}</p>
      <p>{t('web.token.wallet.body')}</p>
      <ul className="plain wallet-next">
        <li>
          <Link href={'/approvals/' + address}>{t('web.token.wallet.approvals')}</Link>
        </li>
        <li>
          <Link href={'/lend/' + address}>{t('web.token.wallet.lend')}</Link>
        </li>
      </ul>
    </article>
  );
}

/** A contract that does not answer as a token (a router, a vault…): no verdict, a way to preview a call to it instead. */
function ContractNote({ address }: { address: string }) {
  const { t } = useT();
  return (
    <article className="result" data-testid="token-contract">
      <h1>{t('web.token.contract.title')}</h1>
      <p className="mono wrap">{address}</p>
      <p>{t('web.token.contract.body')}</p>
      <ul className="plain wallet-next">
        <li>
          <Link href="/tx">{t('web.token.contract.preview')}</Link>
        </li>
        <li>
          <Outbound href={explorerAddress(address)}>{t('web.token.contract.explorer')}</Outbound>
        </li>
      </ul>
    </article>
  );
}

/** A token page: a wallet or a contract that is not a token gets a note instead of a token check (the chain says which). */
export function Token({ address }: { address: string }) {
  const { t, locale } = useT();
  const code = useFetch(() => kindOf(address), locale, 'kind:' + address);
  if (code.kind === 'loading') {
    return (
      <div className="page">
        <p className="note" role="status">
          {t('web.token.loading')}
        </p>
      </div>
    );
  }
  if (code.kind === 'done' && (code.data === 'wallet' || code.data === 'contract')) {
    return <div className="page">{code.data === 'wallet' ? <WalletNote address={address} /> : <ContractNote address={address} />}</div>;
  }
  return <TokenCheck address={address} />;
}

function TokenCheck({ address }: { address: string }) {
  const { t, locale } = useT();
  const state = useFetch((lang) => tokenReport(address, lang), locale, address);
  return (
    <div className="page">
      {state.kind === 'loading' && (
        <p className="note" role="status">
          {t('web.token.loading')}
        </p>
      )}
      {state.kind === 'error' && (
        <p className="alert tone-danger" role="alert">
          {state.msg || t('web.common.offline')}
        </p>
      )}
      {state.kind === 'done' && <Report r={state.data} />}
    </div>
  );
}
