// One guarded quote: what should arrive, the limits KawalRouter will enforce, the refusal if the measuring run
// was refused, the oracle acknowledgement, signing (with the R16 freshness check), then preview against actual.
import { useState } from 'react';
import type { ApiQuote } from '../lib/api';
import { chain, explorerTx } from '../lib/chain';
import { bpsToPercent, shortAddress } from '../lib/format';
import { useT } from '../lib/locale';
import { deliveredFromReceipt, quoteIsStale, tokenAmount, type ReceiptLike } from '../lib/swap';
import { useWallet } from '../lib/useWallet';
import { ensureChain } from '../lib/wallet';
import { Outbound } from './Link';
import { PreviewView } from './PreviewView';

export interface TokenMeta {
  symbol: string;
  decimals: number;
}

type Send =
  | { kind: 'idle' }
  | { kind: 'signing' }
  | { kind: 'stale'; blocks: number }
  | { kind: 'sent'; hash: string }
  | { kind: 'done'; hash: string; ok: boolean; delivered: bigint | null }
  | { kind: 'error'; key: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `demo` is the demo wallet's address when the quote was asked for it: read only, so there is nothing to sign. */
export function SwapQuote({ q, token, demo = null, onRefresh }: { q: ApiQuote; token: TokenMeta | null; demo?: string | null; onRefresh: () => void }) {
  const { t, locale } = useT();
  const wallet = useWallet();
  const [acked, setAcked] = useState(false);
  const [send, setSend] = useState<Send>({ kind: 'idle' });
  const amount = (raw: string | bigint, sign = false) => tokenAmount(raw, token, t('web.swap.baseUnits'), sign);
  // A router error in plain words; an error without a sentence (a token's own revert) is shown by its name.
  const plainReason = (error: string): string | null => {
    const key = 'web.swap.reasons.' + error;
    const text = t(key);
    return text === key ? null : text;
  };
  const expected = q.measured?.delivered ?? q.poolQuote;
  const g = q.guard;

  const sign = async () => {
    const p = wallet.provider;
    if (!p) return;
    setSend({ kind: 'signing' });
    let hash: string;
    try {
      if (!(await ensureChain(p))) return setSend({ kind: 'error', key: 'web.swap.wrongChain' });
      const current = parseInt((await p.request({ method: 'eth_blockNumber' })) as string, 16);
      const behind = quoteIsStale(q.block, current, q.staleAfterBlocks);
      if (behind !== null) return setSend({ kind: 'stale', blocks: behind });
      const { from, to, data, value, gas } = q.tx;
      hash = (await p.request({ method: 'eth_sendTransaction', params: [{ from, to, data, value, gas }] })) as string;
    } catch {
      return setSend({ kind: 'error', key: 'web.swap.rejected' });
    }
    setSend({ kind: 'sent', hash });
    // Poll once a block until the receipt lands or the quote's deadline has passed.
    while (Date.now() / 1000 <= q.deadline + chain.blockTimeSeconds) {
      await sleep(chain.blockTimeSeconds * 1000);
      const r = (await p.request({ method: 'eth_getTransactionReceipt', params: [hash] }).catch(() => null)) as ReceiptLike | null;
      if (r) return setSend({ kind: 'done', hash, ok: parseInt(r.status, 16) === 1, delivered: deliveredFromReceipt(r, q.router) });
    }
  };

  const busy = send.kind === 'signing' || send.kind === 'sent';
  const blocked = (q.ack !== null && !acked) || !wallet.provider || busy || send.kind === 'done';
  const deadline = new Date(q.deadline * 1000).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

  return (
    <article className="result swap-quote" data-testid="swap-quote">
      {q.refusal && (
        <p className="alert tone-danger" role="alert" data-testid="swap-refusal">
          {t('web.swap.refused', { reason: plainReason(q.refusal.error) ?? q.refusal.error })}{' '}
          {plainReason(q.refusal.error) && <code className="reason-code">{q.refusal.error}</code>}
        </p>
      )}
      {q.oracleStale && (
        <p className="alert tone-caution" role="status" data-testid="swap-oracle-stale">
          {t('web.swap.oracleStale', { hours: Math.floor(q.oracleStale.ageSeconds / 3600), max: Math.round(q.oracleStale.maxAgeSeconds / 3600) })}
        </p>
      )}
      {!q.refusal && (
        <section className="swap-expect" aria-labelledby="expect-h">
          <h2 id="expect-h" className="sec">{t('web.swap.expect')}</h2>
          <p className="display mono" data-testid="swap-expect">{amount(expected)}</p>
        </section>
      )}
      <section aria-labelledby="limits-h">
        <h2 id="limits-h" className="sec">{t('web.swap.limits')}</h2>
        <dl className="facts">
          <dt>{t('web.swap.minOut')}</dt>
          <dd className="mono">{amount(g.minOut)}</dd>
          <dt>{t('web.swap.maxTax')}</dt>
          <dd className="mono">{bpsToPercent(g.maxTaxBps)}%</dd>
          <dt>{t('web.swap.oracle')}</dt>
          <dd className="mono">{g.maxOracleDevBps >= 10_000 ? t(q.oracleStale ? 'web.swap.oracleOffStale' : 'web.swap.oracleOff') : bpsToPercent(g.maxOracleDevBps) + '%'}</dd>
          <dt>{t('web.swap.deadline')}</dt>
          <dd className="mono">{deadline}</dd>
        </dl>
        <p className="muted small">{g.probeBps > 0 ? t('web.swap.probe', { pct: bpsToPercent(g.probeBps) }) : t('web.swap.probeOff')}</p>
      </section>
      {q.ack && q.measured && (
        <label className="check swap-ack">
          <input type="checkbox" checked={acked} onChange={(e) => setAcked(e.target.checked)} data-testid="swap-ack" />
          <span>{t('web.swap.ack', { pct: bpsToPercent(q.measured.oracleDevBps) })}</span>
        </label>
      )}
      {demo ? (
        <p className="note swap-demo-note" data-testid="swap-demo-note">
          {t('web.swap.demoNote', { address: shortAddress(demo) })}
        </p>
      ) : send.kind === 'stale' ? (
        <div className="swap-stale" role="status">
          <p className="note">{t('web.swap.stale', { blocks: send.blocks })}</p>
          <button type="button" className="btn btn-accent btn-wide" onClick={onRefresh}>
            {t('web.swap.refresh')}
          </button>
        </div>
      ) : (
        <button type="button" className={'btn btn-wide ' + (q.refusal ? 'btn-quiet' : 'btn-accent')} disabled={blocked} onClick={() => void sign()} data-testid="swap-sign">
          {busy ? t('web.swap.signing') : t(q.refusal ? 'web.swap.signAnyway' : 'web.swap.sign')}
        </button>
      )}
      {send.kind === 'error' && (
        <p className="alert tone-danger" role="alert">
          {t(send.key)}
        </p>
      )}
      {(send.kind === 'sent' || send.kind === 'done') && (
        <p className="hash" role="status">
          <span>{send.kind === 'sent' ? t('web.swap.sent') : t('web.swap.tx')}</span>
          <Outbound href={explorerTx(send.hash)} className="addr mono wrap">
            {send.hash}
          </Outbound>
        </p>
      )}
      {send.kind === 'done' && !send.ok && (
        <p className="alert tone-danger" role="alert" data-testid="swap-failed">
          {t('web.swap.failed')}
        </p>
      )}
      {send.kind === 'done' && send.ok && send.delivered !== null && (
        <section aria-labelledby="outcome-h" data-testid="swap-outcome">
          <h2 id="outcome-h" className="sec">{t('web.swap.outcome')}</h2>
          <dl className="facts">
            <dt>{t('web.swap.predicted')}</dt>
            <dd className="mono">{amount(expected)}</dd>
            <dt>{t('web.swap.actual')}</dt>
            <dd className="mono">{amount(send.delivered)}</dd>
            <dt>{t('web.swap.difference')}</dt>
            <dd className="mono">{amount(send.delivered - BigInt(expected), true)}</dd>
          </dl>
        </section>
      )}
      <details className="swap-preview">
        <summary>{t(demo ? 'web.swap.previewDemo' : 'web.swap.preview')}</summary>
        <PreviewView p={q.preview} />
      </details>
    </article>
  );
}
