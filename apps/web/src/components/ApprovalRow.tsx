// One open approval: token, who can spend, how much, age, R01–R04, and the revoke. The revoke is previewed
// through the engine first; signing is offered only when the connected wallet is the owner.
import { useState } from 'react';
import limits from '../../../../config/limits.json';
import { simulate, type ApiApproval, type ApiPreview } from '../lib/api';
import { chain, explorerAddress, explorerTx } from '../lib/chain';
import { ageParts, formatUnits, groupInt, shortAddress } from '../lib/format';
import { useT } from '../lib/locale';
import { useWallet } from '../lib/useWallet';
import { ensureChain } from '../lib/wallet';
import { Icon } from './Icon';
import { Outbound } from './Link';
import { PreviewView } from './PreviewView';
import { Warnings } from './Warnings';

type Step =
  | { kind: 'idle' }
  | { kind: 'previewing' }
  | { kind: 'preview'; p: ApiPreview }
  | { kind: 'previewError'; msg: string }
  | { kind: 'signing'; p: ApiPreview }
  | { kind: 'sent'; p: ApiPreview; hash: string }
  | { kind: 'done'; p: ApiPreview; hash: string; ok: boolean }
  | { kind: 'error'; p: ApiPreview; key: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function Amount({ a }: { a: ApiApproval }) {
  const { t } = useT();
  if (a.kind === 'operator') return <>{t('web.approvals.operator')}</>;
  if (a.unlimited) return <span className="tone-danger">{t('web.approvals.unlimited')}</span>;
  return <span className="mono">{a.decimals === null || a.amount === null ? a.amount : formatUnits(a.amount, a.decimals)}</span>;
}

export function ApprovalRow({ a, owner }: { a: ApiApproval; owner: string }) {
  const { t, locale } = useT();
  const wallet = useWallet();
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const age = ageParts(a.ageSeconds);
  const spenderNote = a.spenderHasCode === false ? 'noCode' : a.spenderVerified === false ? 'unverified' : a.spenderVerified ? 'verified' : null;
  const isOwner = wallet.account !== null && wallet.account.toLowerCase() === owner.toLowerCase();

  const preview = async () => {
    setStep({ kind: 'previewing' });
    try {
      const p = await simulate({ from: owner, to: a.revoke.to, data: a.revoke.data, value: '0', assumeFunded: true }, locale);
      setStep({ kind: 'preview', p });
    } catch (e) {
      setStep({ kind: 'previewError', msg: e instanceof Error ? e.message : '' });
    }
  };

  const sign = async (p: ApiPreview) => {
    const w = wallet.provider;
    if (!w || !isOwner) return;
    setStep({ kind: 'signing', p });
    let hash: string;
    try {
      if (!(await ensureChain(w))) return setStep({ kind: 'error', p, key: 'web.swap.wrongChain' });
      hash = (await w.request({ method: 'eth_sendTransaction', params: [{ from: owner, to: a.revoke.to, data: a.revoke.data, value: '0x0' }] })) as string;
    } catch {
      return setStep({ kind: 'error', p, key: 'web.swap.rejected' });
    }
    setStep({ kind: 'sent', p, hash });
    for (let i = 0; i < limits.approvals.revokeWaitBlocks; i++) {
      await sleep(chain.blockTimeSeconds * 1000);
      const r = (await w.request({ method: 'eth_getTransactionReceipt', params: [hash] }).catch(() => null)) as { status: string } | null;
      if (r) return setStep({ kind: 'done', p, hash, ok: parseInt(r.status, 16) === 1 });
    }
  };

  const shown = 'p' in step ? step.p : null;
  return (
    <li className="approval" data-testid="approval">
      <div className="approval-main">
        <p className="approval-token">
          <Outbound href={explorerAddress(a.token)} className="approval-sym">
            {a.symbol ?? shortAddress(a.token)}
          </Outbound>
          <span className="mono muted small">{shortAddress(a.token)}</span>
        </p>
        <dl className="facts approval-facts">
          <dt>{t('web.approvals.spender')}</dt>
          <dd>
            <Outbound href={explorerAddress(a.spender)} className="addr mono">
              {a.spenderName ?? shortAddress(a.spender)}
            </Outbound>
            {spenderNote && <span className="approval-note small">{t('web.approvals.' + spenderNote)}</span>}
          </dd>
          <dt>{t('web.approvals.amount')}</dt>
          <dd data-testid="approval-amount">
            <Amount a={a} />
          </dd>
        </dl>
        <p className="muted small">
          {t('web.approvals.granted', { age: t('web.approvals.' + age.unit, { n: age.n }), block: groupInt(a.grantedBlock) })}
        </p>
      </div>
      {a.warnings.length > 0 && <Warnings warnings={a.warnings} />}
      <div className="approval-actions">
        {(step.kind === 'idle' || step.kind === 'previewError') && (
          <button type="button" className="btn btn-quiet" onClick={() => void preview()} data-testid="revoke-preview">
            {t('web.approvals.revoke')}
          </button>
        )}
        {step.kind === 'previewing' && (
          <p className="note" role="status">
            {t('web.approvals.previewing')}
          </p>
        )}
        {step.kind === 'previewError' && (
          <p className="alert tone-danger" role="alert">
            {t('web.approvals.previewFailed', { message: step.msg })}
          </p>
        )}
      </div>
      {shown && (
        <section className="approval-preview" aria-label={t('web.approvals.previewTitle')} data-testid="revoke-result">
          <h3 className="sec">{t('web.approvals.previewTitle')}</h3>
          <PreviewView p={shown} />
          {step.kind === 'preview' &&
            (isOwner ? (
              <button type="button" className="btn btn-accent" onClick={() => void sign(shown)} data-testid="revoke-sign">
                {t('web.approvals.sign')}
              </button>
            ) : wallet.account ? (
              <p className="note">{t('web.approvals.wrongAccount', { account: shortAddress(wallet.account) })}</p>
            ) : (
              <>
                <p className="note">{t('web.approvals.connect')}</p>
                <button type="button" className="btn btn-quiet" onClick={() => void wallet.start()} data-testid="revoke-connect">
                  <Icon name="wallet" size={16} />
                  {t('web.wallet.connect')}
                </button>
              </>
            ))}
          {(step.kind === 'signing' || step.kind === 'sent') && (
            <p className="note" role="status">
              {t('web.approvals.sent')}
            </p>
          )}
          {step.kind === 'error' && (
            <p className="alert tone-danger" role="alert">
              {t(step.key)}
            </p>
          )}
          {step.kind === 'done' && (
            <p className={'alert ' + (step.ok ? 'tone-ok' : 'tone-danger')} role="status" data-testid="revoke-done">
              {t(step.ok ? 'web.approvals.confirmed' : 'web.approvals.failed')}{' '}
              <Outbound href={explorerTx(step.hash)}>{shortAddress(step.hash)}</Outbound>
            </p>
          )}
        </section>
      )}
    </li>
  );
}
