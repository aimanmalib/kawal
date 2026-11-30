// The API key of a paid plan on /plans (decision 0073). The wallet signs the message GET /v1/keys/challenge returns
// (personal_sign: free, no transaction), POST /v1/keys checks it and the plan on KawalPlans, and the key is shown here
// once with a copy button. Kawal keeps only the key's hash, so this is the only place it is ever shown.
import { useState } from 'react';
import { ApiError, createKey, keyChallenge, type ApiKeyIssued } from '../lib/api';
import { useT } from '../lib/locale';
import type { Eip1193 } from '../lib/wallet';
import { Icon } from './Icon';

type State =
  | { kind: 'idle' }
  | { kind: 'asking' }
  | { kind: 'signing' }
  | { kind: 'checking' }
  | { kind: 'done'; issued: ApiKeyIssued; copied: boolean }
  | { kind: 'error'; message: string };

const WAIT = { asking: 'web.plans.key.asking', signing: 'web.plans.key.signing', checking: 'web.plans.key.checking' } as const;

/** UTF-8 text as 0x hex, the form of personal_sign's message that every wallet takes. */
export const hexUtf8 = (text: string): string => '0x' + Array.from(new TextEncoder().encode(text), (b) => b.toString(16).padStart(2, '0')).join('');

export function PlanKey({ provider, account, plan, times, when }: { provider: Eip1193; account: string; plan: string; times: number; when: (sec: number) => string }) {
  const { t, locale } = useT();
  const [s, setS] = useState<State>({ kind: 'idle' });
  const wait = s.kind === 'asking' || s.kind === 'signing' || s.kind === 'checking' ? WAIT[s.kind] : null;
  const failed = (e: unknown) => setS({ kind: 'error', message: (e instanceof ApiError && e.message) || t('web.plans.key.failed') });

  const get = async () => {
    setS({ kind: 'asking' });
    let message: string;
    try {
      message = (await keyChallenge(account, locale)).message;
    } catch (e) {
      return failed(e);
    }
    setS({ kind: 'signing' });
    let signature: string;
    try {
      signature = (await provider.request({ method: 'personal_sign', params: [hexUtf8(message), account] })) as string;
    } catch {
      return setS({ kind: 'error', message: t('web.plans.key.rejected') });
    }
    setS({ kind: 'checking' });
    try {
      setS({ kind: 'done', issued: await createKey({ account, message, signature }, locale), copied: false });
    } catch (e) {
      failed(e);
    }
  };

  const copy = async (issued: ApiKeyIssued) => {
    try {
      await navigator.clipboard.writeText(issued.key);
      setS({ kind: 'done', issued, copied: true });
    } catch {
      // No clipboard (an insecure page or a refused permission): the key stays on screen to select by hand.
    }
  };

  return (
    <section aria-labelledby="plans-key-h" className="plan-key" data-testid="plans-key">
      <h2 id="plans-key-h" className="sec">
        {t('web.plans.key.title')}
      </h2>
      <p>{t('web.plans.key.lede', { plan, n: times })}</p>
      {s.kind !== 'done' && (
        <button type="button" className="btn btn-accent" disabled={wait !== null} onClick={() => void get()} data-testid="plans-key-get">
          <Icon name="shield" size={16} />
          {t('web.plans.key.get')}
        </button>
      )}
      {wait && (
        <p className="note" role="status">
          {t(wait)}
        </p>
      )}
      {s.kind === 'error' && (
        <p className="alert tone-danger" role="alert" data-testid="plans-key-error">
          {s.message}
        </p>
      )}
      {s.kind === 'done' && (
        <>
          <p className="muted small">{t('web.plans.key.yours')}</p>
          <code className="plan-key-value mono" data-testid="plans-key-value">
            {s.issued.key}
          </code>
          <button type="button" className="btn btn-quiet" onClick={() => void copy(s.issued)} data-testid="plans-key-copy">
            {t(s.copied ? 'web.plans.key.copied' : 'web.plans.key.copy')}
          </button>
          <p className="alert tone-caution" role="status" data-testid="plans-key-once">
            {t('web.plans.key.once')}
          </p>
          <p className="muted small">{t('web.plans.key.use', { header: s.issued.header, date: when(s.issued.paidUntil) })}</p>
        </>
      )}
    </section>
  );
}
