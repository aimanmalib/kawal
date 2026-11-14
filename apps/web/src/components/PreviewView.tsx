// A preview in plain words: outcome, warnings, what moves in and out of the sender, approvals, and the call tree.
import type { ApiPreview } from '../lib/api';
import { chain, explorerAddress, explorerBlock } from '../lib/chain';
import { formatUnits, groupInt, shortAddress, signed, usd } from '../lib/format';
import { useT } from '../lib/locale';
import { Icon } from './Icon';
import { Outbound } from './Link';
import { Warnings } from './Warnings';

function Addr({ a, names }: { a: string; names: Record<string, string> }) {
  const name = names[a.toLowerCase()] ?? names[a];
  return (
    <Outbound href={explorerAddress(a)} className="addr">
      {name ? <span>{name}</span> : <span className="mono">{shortAddress(a)}</span>}
    </Outbound>
  );
}

function deltaClass(raw: string) {
  const v = BigInt(raw);
  return v > 0n ? 'delta up' : v < 0n ? 'delta down' : 'delta';
}

export function PreviewView({ p }: { p: ApiPreview }) {
  const { t } = useT();
  const sender = p.native.find((n) => n.address.toLowerCase() === p.from.toLowerCase());
  const qiePrice = p.usd.qie?.price ?? null;
  return (
    <article className="result" data-testid="preview" aria-live="polite">
      <header className={'outcome ' + (p.success ? 'outcome-ok' : 'outcome-fail')}>
        <Icon name={p.success ? 'ok' : 'danger'} size={22} />
        <div>
          <h2>{p.success ? t('web.preview.success') : t('web.preview.reverted')}</h2>
          {!p.success && p.revertReason && <p className="mono wrap">{p.revertReason}</p>}
        </div>
        <Outbound href={explorerBlock(p.block)} className="stamp">
          {t('web.common.atBlock', { block: groupInt(p.block) })}
        </Outbound>
      </header>
      {p.mode === 'limited' && <p className="note">{t('web.preview.limited')}</p>}
      {p.assumeFunded && <p className="note">{t('web.preview.assumedFunded')}</p>}

      <section aria-labelledby="pv-warn">
        <h2 id="pv-warn" className="sec">{t('web.preview.warnings')}</h2>
        <Warnings warnings={p.warnings} />
      </section>

      <section aria-labelledby="pv-changes">
        <h2 id="pv-changes" className="sec">{t('web.preview.changes')}</h2>
        <table className="ledger">
          <thead>
            <tr>
              <th scope="col">{t('web.preview.asset')}</th>
              <th scope="col" className="num">{t('web.preview.change')}</th>
            </tr>
          </thead>
          <tbody>
            {sender && sender.delta !== '0' && (
              <tr>
                <th scope="row">{chain.native.symbol}</th>
                <td className="num">
                  <span className={deltaClass(sender.delta)}>{signed(sender.delta, chain.native.decimals)}</span>
                  {qiePrice !== null && <span className="usd">{usd((Number(sender.delta) / 1e18) * qiePrice)}</span>}
                  {sender.gasCost && <span className="sub">{t('web.preview.gasIncluded', { gas: formatUnits(sender.gasCost, 18) })}</span>}
                </td>
              </tr>
            )}
            {p.tokens.map((c) => (
              <tr key={c.token}>
                <th scope="row">
                  <Outbound href={explorerAddress(c.token)} className="addr">
                    {c.symbol ?? shortAddress(c.token)}
                  </Outbound>
                </th>
                <td className="num">
                  <span className={deltaClass(c.delta)}>{c.decimals === null ? c.delta : signed(c.delta, c.decimals)}</span>
                  {c.difference !== '0' && c.decimals !== null && (
                    <span className="sub tone-caution">{t('web.preview.difference', { amount: formatUnits(c.difference, c.decimals) })}</span>
                  )}
                </td>
              </tr>
            ))}
            {p.nfts.map((n) => (
              <tr key={n.token + n.tokenId}>
                <th scope="row">
                  <Addr a={n.token} names={p.names} /> <span className="mono">#{n.tokenId}</span>
                </th>
                <td className="num">{t(n.direction === 'in' ? 'web.preview.nftIn' : 'web.preview.nftOut')}</td>
              </tr>
            ))}
            {(!sender || sender.delta === '0') && p.tokens.length === 0 && p.nfts.length === 0 && (
              <tr>
                <td colSpan={2} className="empty">{t('web.preview.noChanges')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {p.approvals.length > 0 && (
        <section aria-labelledby="pv-appr">
          <h2 id="pv-appr" className="sec">{t('web.preview.approvals')}</h2>
          <ul className="plain">
            {p.approvals.map((a, i) => (
              <li key={i}>
                <Addr a={a.spender} names={p.names} />{' '}
                {t(a.approved ? (a.unlimited ? 'web.preview.approvalUnlimited' : 'web.preview.approvalAmount') : 'web.preview.approvalRevoked', {
                  amount: a.amount ?? '',
                })}{' '}
                <Addr a={a.token} names={p.names} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {p.calls.length > 0 && (
        <details className="calls">
          <summary>
            <Icon name="chevron" size={16} />
            {t('web.preview.calls', { count: p.calls.length })}
          </summary>
          <ol className="tree">
            {p.calls.map((c, i) => (
              <li key={i} style={{ paddingInlineStart: Math.min(c.depth, 8) * 14 }} className={c.error ? 'tone-danger' : undefined}>
                <span className="mono call-type">{c.type}</span> {c.to ? <Addr a={c.to} names={p.names} /> : '—'}{' '}
                <span className="mono">{c.function ?? c.selector ?? ''}</span>
                {c.value !== '0' && <span className="mono"> · {formatUnits(c.value, 18)} {chain.native.symbol}</span>}
                {c.error && <span className="mono"> · {c.error}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </article>
  );
}
