// Approvals (PRD 4.7): paste an address or a `.qie` name and see every approval it still holds, read from the
// chain now, with R01–R04 and a revoke that is previewed before the owner's wallet signs it. No wallet is
// needed to look.
import { ApprovalRow } from '../components/ApprovalRow';
import { Icon } from '../components/Icon';
import { Outbound } from '../components/Link';
import { OwnerSearch } from '../components/OwnerSearch';
import { approvals, type ApiApprovals } from '../lib/api';
import { explorerAddress, explorerBlock } from '../lib/chain';
import { groupInt } from '../lib/format';
import { useT } from '../lib/locale';
import { useFetch } from '../lib/useFetch';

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
      <OwnerSearch ns="approvals" initial={owner ?? ''} />
      {owner && <Loaded owner={owner} />}
    </div>
  );
}
