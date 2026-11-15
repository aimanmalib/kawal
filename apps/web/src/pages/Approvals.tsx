// Approvals (PRD 4.7): paste an address or a `.qie` name and see every approval it still holds, read from the
// chain now, with R01–R04 and a revoke that is previewed before the owner's wallet signs it. No wallet is
// needed to look.
import { useState, type FormEvent } from 'react';
import { ApprovalRow } from '../components/ApprovalRow';
import { Icon } from '../components/Icon';
import { Outbound } from '../components/Link';
import { approvals, type ApiApprovals } from '../lib/api';
import { chain, explorerAddress, explorerBlock } from '../lib/chain';
import { classify } from '../lib/classify';
import { groupInt } from '../lib/format';
import { useT } from '../lib/locale';
import { navigate } from '../lib/router';
import { useFetch } from '../lib/useFetch';

function Search({ initial }: { initial: string }) {
  const { t } = useT();
  const [value, setValue] = useState(initial);
  const [bad, setBad] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input = classify(value, chain.tld);
    if (input.kind === 'address' || input.kind === 'name') return navigate('/approvals/' + input.value);
    setBad(true);
    document.getElementById('approvals-owner')?.focus();
  };
  return (
    <form className="omni" onSubmit={submit} role="search">
      <label htmlFor="approvals-owner" className="sr-only">
        {t('web.approvals.label')}
      </label>
      <input
        id="approvals-owner"
        className="input mono"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setBad(false);
        }}
        placeholder={t('web.approvals.placeholder', { tld: chain.tld })}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        aria-invalid={bad || undefined}
        aria-describedby={bad ? 'approvals-owner-err' : undefined}
      />
      <button type="submit" className="btn btn-accent">
        {t('web.approvals.go')}
        <Icon name="arrow" />
      </button>
      {bad && (
        <p id="approvals-owner-err" className="field-err" role="alert">
          {t('web.approvals.invalid', { tld: chain.tld })}
        </p>
      )}
    </form>
  );
}

function Report({ r }: { r: ApiApprovals }) {
  const { t } = useT();
  return (
    <article className="result" data-testid="approvals-report">
      <header className="approvals-head">
        {r.name && <p className="approvals-name">{t('web.approvals.nameNote', { name: r.name })}</p>}
        <Outbound href={explorerAddress(r.owner)} className="addr mono wrap">
          <span data-testid="approvals-owner">{r.owner}</span>
        </Outbound>
        <p className="muted small">
          {t('web.approvals.summary', { count: r.items.length })}{' '}
          <Outbound href={explorerBlock(r.block)} className="stamp">
            {t('web.common.atBlock', { block: groupInt(r.block) })}
          </Outbound>
        </p>
      </header>
      {r.items.length === 0 && (
        <p className="calm" data-testid="approvals-none">
          <Icon name="ok" />
          <span>{t('web.approvals.none')}</span>
        </p>
      )}
      {r.items.length > 0 && (
        <ul className="approvals" data-testid="approvals-list">
          {r.items.map((a) => (
            <ApprovalRow key={a.kind + a.token + a.spender} a={a} owner={r.owner} />
          ))}
        </ul>
      )}
      <div className="approvals-notes muted small">
        {r.cleared > 0 && <p>{t('web.approvals.cleared', { count: r.cleared })}</p>}
        {r.unreadable > 0 && <p>{t('web.approvals.unreadable', { count: r.unreadable })}</p>}
        {r.truncated && <p className="tone-caution">{t('web.approvals.truncated')}</p>}
      </div>
    </article>
  );
}

function Loaded({ owner }: { owner: string }) {
  const { t, locale } = useT();
  const state = useFetch((lang) => approvals(owner, lang), locale, owner);
  if (state.kind === 'loading') {
    return (
      <p className="note" role="status">
        {t('web.approvals.loading')}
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

export function Approvals({ owner }: { owner: string | null }) {
  const { t } = useT();
  return (
    <div className="page">
      <h1 className="display">{t('web.approvals.title')}</h1>
      <p className="lede">{t('web.approvals.lede')}</p>
      <Search initial={owner ?? ''} />
      {owner && <Loaded owner={owner} />}
    </div>
  );
}
