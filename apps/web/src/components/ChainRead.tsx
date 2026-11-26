// "Read it on chain" on the token page: the browser reads KawalAttest.latest() from the public QIE RPC itself and
// shows the verdict, check block and report hash beside the report, marked as matching Kawal's record or not.
import { useState } from 'react';
import type { ApiTokenReport } from '../lib/api';
import type { Agreement, ChainVerdict } from '../lib/chainRead';
import { chain, explorerBlock } from '../lib/chain';
import { groupInt } from '../lib/format';
import { useT } from '../lib/locale';
import { Icon } from './Icon';
import { Outbound } from './Link';

type State = { kind: 'idle' } | { kind: 'reading' } | { kind: 'failed'; error: string } | { kind: 'done'; c: ChainVerdict; agree: Agreement };

const host = new URL(chain.rpc[0]!).host;
const agreeIcon = { matches: 'ok', differs: 'caution', none: 'info' } as const;
const agreeTone = { matches: 'ok', differs: 'caution', none: 'info' } as const;

export function ChainRead({ r }: { r: ApiTokenReport }) {
  const { t, locale } = useT();
  const [state, setState] = useState<State>({ kind: 'idle' });

  async function read() {
    setState({ kind: 'reading' });
    try {
      const lib = await import('../lib/chainRead');
      const c = await lib.readLatest(r.token);
      setState({ kind: 'done', c, agree: lib.agreement(c, r.attestation ?? null) });
    } catch (e) {
      setState({ kind: 'failed', error: e instanceof Error ? e.message : String(e) });
    }
  }

  const written = (s: number) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(s * 1000)) + ' UTC';

  return (
    <section className="chain-read" aria-labelledby="chain-read-h" data-testid="chain-read">
      <div className="chain-read-intro">
        <h2 id="chain-read-h" className="sec">{t('web.token.chain.title')}</h2>
        <p className="muted small">{t('web.token.chain.how', { host })}</p>
      </div>
      <button type="button" className="btn btn-quiet" onClick={() => void read()} disabled={state.kind === 'reading'}>
        {t(state.kind === 'done' || state.kind === 'failed' ? 'web.token.chain.again' : 'web.token.chain.button')}
      </button>
      <div role="status" aria-live="polite" className="chain-read-out">
        {state.kind === 'reading' && <p className="muted small">{t('web.token.chain.reading', { host })}</p>}
        {state.kind === 'failed' && <p className="tone-danger small">{t('web.token.chain.failed', { error: state.error })}</p>}
        {state.kind === 'done' && (
          <>
            <p className={'chain-agree tone-' + agreeTone[state.agree]} data-testid="chain-agree" data-agree={state.agree}>
              <Icon name={agreeIcon[state.agree]} size={18} />
              <span>{t('web.token.chain.' + state.agree)}</span>
            </p>
            {state.c.verdict > 0 && (
              <dl className="facts">
                <dt>{t('web.token.chain.verdict')}</dt>
                <dd>{t('token.verdict.' + state.c.verdict)}</dd>
                <dt>{t('web.token.chain.block')}</dt>
                <dd>
                  <Outbound href={explorerBlock(state.c.atBlock)} className="mono">{groupInt(state.c.atBlock)}</Outbound>
                </dd>
                <dt>{t('web.token.chain.written')}</dt>
                <dd>{written(state.c.atTime)}</dd>
                <dt>{t('web.token.chain.hash')}</dt>
                <dd><code className="mono wrap">{state.c.reportHash}</code></dd>
              </dl>
            )}
            {state.agree === 'matches' && state.c.reportHash.toLowerCase() !== r.reportHash.toLowerCase() && (
              <p className="muted small">{t('web.token.chain.newer', { block: groupInt(r.block) })}</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
