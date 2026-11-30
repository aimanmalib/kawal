// /judge (PRD 4.11): "Verify in 5 minutes". Four ways in (watch, check, try, read), then ten steps, each pointing at something a judge can check on QIE
// mainnet. Addresses and transaction hashes come from config/mainnet.json, numbers from docs/MEASURED.md, the
// rubric weights from config/judge.json. Anything not on mainnet yet says so instead of showing a placeholder.
import { useEffect, type ReactNode } from 'react';
import judge from '../../../../config/judge.json';
import mainnet from '../../../../config/mainnet.json';
import { networkStatus } from '../lib/api';
import { explorerAddress, explorerTx } from '../lib/chain';
import { examples } from '../lib/examples';
import { measured, measuredSection } from '../lib/measured';
import { useT } from '../lib/locale';
import { useFetch } from '../lib/useFetch';
import { Link, Outbound } from '../components/Link';
import { MeasuredFact } from '../components/MeasuredFact';
import { JudgeOracle } from '../components/JudgeOracle';
import { JudgePaths } from '../components/JudgePaths';
import { WhoBuilt } from '../components/WhoBuilt';

const STEPS = ['gap', 'preview', 'tokens', 'rejected', 'oracle', 'contracts', 'measured', 'rubrics', 'limits', 'team'] as const;
type Step = (typeof STEPS)[number];

const kawal = mainnet.kawal;
const GAP_BODY = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_simulateV1', params: [{ blockStateCalls: [] }, 'latest'] });

function Step({ id, children }: { id: Step; children: ReactNode }) {
  const { t } = useT();
  const n = STEPS.indexOf(id) + 1;
  return (
    <section className="judge-step" id={id} aria-labelledby={`judge-${id}`}>
      <h2 id={`judge-${id}`}>
        <span className="judge-n mono" aria-hidden="true">
          {n}
        </span>
        {t('web.judge.' + id + '.title')}
      </h2>
      <p className="judge-lede">{t('web.judge.' + id + '.lede')}</p>
      {children}
    </section>
  );
}

function Pending() {
  const { t } = useT();
  return <span className="muted">{t('web.judge.pending')}</span>;
}

function Facts({ id }: { id: string }) {
  const s = measuredSection(id);
  if (!s) return null;
  return (
    <ul className="judge-facts">
      {s.facts.map((f) => (
        <li key={f}>
          <MeasuredFact fact={f} />
        </li>
      ))}
    </ul>
  );
}

function LiveGap() {
  const { t, locale } = useT();
  const s = useFetch(networkStatus, locale, 'status');
  if (s.kind === 'loading') return <p className="muted">{t('web.judge.gap.checking')}</p>;
  const gap = s.kind === 'done' ? s.data.gap : null;
  if (!gap) return <p className="muted">{t('web.judge.gap.noAnswer')}</p>;
  return (
    <p data-testid="judge-gap">
      {gap.available
        ? t('web.judge.gap.available', { host: gap.host })
        : t('web.judge.gap.error', { host: gap.host, code: String(gap.code), message: gap.message ?? '' })}
    </p>
  );
}

function Contract({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className="mono">{value ? <Outbound href={explorerAddress(value)}>{value}</Outbound> : <Pending />}</dd>
    </div>
  );
}

function TxLink({ label, hash }: { label: string; hash: string | null }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className="mono">{hash ? <Outbound href={explorerTx(hash)}>{hash}</Outbound> : <Pending />}</dd>
    </div>
  );
}

export function Judge() {
  const { t } = useT();
  const curl = `curl -s -X POST ${mainnet.rpc[0]} -H 'content-type: application/json' -d '${GAP_BODY}'`;
  const approve = examples().find((e) => e.key === 'approve')!;
  // In-app links such as /judge#oracle arrive after the page renders, so the browser cannot jump there itself.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);
  return (
    <div className="page judge">
      <h1>{t('web.judge.title')}</h1>
      <JudgePaths />
      <p className="lede">{t('web.judge.lede')}</p>
      <ol className="judge-toc">
        {STEPS.map((id) => (
          <li key={id}>
            <a href={'#' + id}>{t('web.judge.' + id + '.title')}</a>
          </li>
        ))}
      </ol>

      <Step id="gap">
        <LiveGap />
        <pre className="docs-code mono" tabIndex={0} aria-label={t('web.judge.gap.try')}>
          <code>{curl}</code>
        </pre>
        <Facts id="measure-gap" />
      </Step>

      <Step id="preview">
        <Link href={approve.href} className="btn">
          {t('web.judge.preview.open')}
        </Link>
      </Step>

      <Step id="tokens">
        <p>
          <Link href="/tokens">{t('web.judge.tokens.board')}</Link>
        </p>
        <dl className="docs-addr" data-testid="judge-fixtures">
          {Object.entries(kawal.fixtures).map(([name, a]) => (
            <div key={name}>
              <dt>{t('web.judge.tokens.fixture.' + name)}</dt>
              <dd className="mono">{a ? <Link href={'/token/' + a}>{a}</Link> : <Pending />}</dd>
            </div>
          ))}
        </dl>
      </Step>

      <Step id="rejected">
        <dl className="docs-addr" data-testid="judge-evidence">
          <TxLink label={t('web.judge.rejected.refused')} hash={kawal.evidence.rejected} />
          <TxLink label={t('web.judge.rejected.guarded')} hash={kawal.evidence.guarded} />
        </dl>
      </Step>

      <Step id="oracle">
        <JudgeOracle />
        <Facts id="measure-oracle" />
      </Step>

      <Step id="contracts">
        <dl className="docs-addr" data-testid="judge-contracts">
          <Contract label={t('web.docs.router')} value={kawal.router} />
          <Contract label={t('web.docs.attest')} value={kawal.attest} />
          <Contract label={t('web.docs.lens')} value={kawal.lens} />
          <Contract label={t('web.docs.plansContract')} value={kawal.plans} />
        </dl>
      </Step>

      <Step id="measured">
        {measured.map((s) => (
          <div key={s.id} className="judge-measured">
            <h3>{s.title}</h3>
            <p className="muted small">{s.generated}</p>
            <Facts id={s.id} />
          </div>
        ))}
        <p>
          <Link href="/stats">{t('web.judge.measured.live')}</Link>
        </p>
      </Step>

      <Step id="rubrics">
        {judge.rubrics.map((r) => (
          <div key={r.id} className="judge-rubric">
            <h3>{t('web.judge.rubrics.' + r.id + '.name')}</h3>
            <dl>
              {r.criteria.map((c) => (
                <div key={c.id}>
                  <dt>
                    <span>{t('web.judge.rubrics.' + r.id + '.' + c.id + '.name')}</span>
                    <span className="mono">{c.weight}%</span>
                  </dt>
                  <dd>
                    {t('web.judge.rubrics.' + r.id + '.' + c.id + '.how')}{' '}
                    {c.href.startsWith('#') ? <a href={c.href}>{t('web.judge.check')}</a> : <Link href={c.href}>{t('web.judge.check')}</Link>}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </Step>

      <Step id="limits">
        <ul className="docs-list">
          {kawal.router === null && <li>{t('web.judge.limits.notOnMainnet')}</li>}
          {judge.limitations.map((k) => (
            <li key={k}>{t('web.docs.limitation.' + k)}</li>
          ))}
        </ul>
      </Step>

      <Step id="team">
        <WhoBuilt />
      </Step>
    </div>
  );
}
