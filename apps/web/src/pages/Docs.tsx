// /docs (PRD 4.11): SDK and its command line (decision 0070), REST API, MCP, contract addresses, security and trust (decision 0065), limits, API keys (decision 0073) and limitations. The API list and the limits
// come from /openapi.json (which the server builds from its own routes and limits.json), the addresses from
// the same generated registry kawal-sdk ships, and the example is the type-checked file in examples/.
import { useEffect, type ReactNode } from 'react';
import sdkPackage from '../../../../packages/sdk/package.json';
import guardManifest from '../../../../packages/sdk/guard/manifest.json';
import { addresses } from '../../../../packages/sdk/src/registry/generated';
import { DEFAULT_TIMEOUT_MS } from '../../../../packages/sdk/src/client';
import example from '../../../../examples/preview-before-sign.ts?raw';
import judge from '../../../../config/judge.json';
import limits from '../../../../config/limits.json';
import pricing from '../../../../config/pricing.json';
import { openApi, type ApiOpenApi } from '../lib/api';
import { explorerAddress } from '../lib/chain';
import { groupInt } from '../lib/format';
import { useT } from '../lib/locale';
import { useFetch } from '../lib/useFetch';
import { Link, Outbound } from '../components/Link';

const SECTIONS = ['guard', 'sdk', 'api', 'mcp', 'contracts', 'trust', 'limits', 'keys', 'limitations'] as const;
// Which of the trust items in config/judge.json each heading covers; the text is web.docs.trustItem.<group>.<key>.
const TRUST = [
  ['chain', 'trustChain'],
  ['server', 'trustServer'],
  ['kept', 'trustKept'],
] as const;
const GUARD_STEPS = ['download', 'developer', 'load', 'use'] as const;
const METHODS = ['get', 'post', 'delete'] as const;

function Section({ id, children }: { id: (typeof SECTIONS)[number]; children: ReactNode }) {
  const { t } = useT();
  return (
    <section className="docs-block" id={id} aria-labelledby={`docs-${id}`}>
      <h2 id={`docs-${id}`}>{t('web.docs.' + id)}</h2>
      {children}
    </section>
  );
}

function Address({ label, value }: { label: string; value: string | null }) {
  const { t } = useT();
  return (
    <div>
      <dt>{label}</dt>
      <dd className="mono">
        {value ? <Outbound href={explorerAddress(value)}>{value}</Outbound> : <span className="muted">{t('web.docs.notDeployed')}</span>}
      </dd>
    </div>
  );
}

function ApiList({ spec }: { spec: ApiOpenApi }) {
  const ops = Object.entries(spec.paths).flatMap(([path, item]) =>
    METHODS.flatMap((m) => (item[m] ? [{ method: m, path, op: item[m] }] : [])),
  );
  return (
    <>
      {spec.tags.map((tag) => (
        <div key={tag.name} className="docs-group">
          <h3>{tag.description}</h3>
          <ul className="docs-ops" data-testid={`docs-ops-${tag.name}`}>
            {ops
              .filter((o) => o.op.tags.includes(tag.name))
              .map(({ method, path, op }) => (
                <li key={method + path}>
                  <p className="docs-route">
                    <span className="docs-method mono">{method.toUpperCase()}</span>
                    <code className="docs-path">{path}</code>
                  </p>
                  <p className="docs-summary">{op.summary}</p>
                  <p className="muted small">{op.description}</p>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </>
  );
}

/** MCP client config with Kawal next to QIE's own read-only server; both come from /openapi.json. */
function Mcp({ spec, origin }: { spec: ApiOpenApi; origin: string }) {
  const { t } = useT();
  const m = spec['x-kawal'].mcp;
  const url = origin + m.path;
  const clientConfig = { mcpServers: { kawal: { type: 'http', url }, 'qie-wallet': { type: 'http', url: m.companion.url } } };
  return (
    <>
      <p>{t('web.docs.mcpLede', { url })}</p>
      <h3>{t('web.docs.mcpTools')}</h3>
      <ul className="docs-list mono" data-testid="docs-mcp-tools">
        {m.tools.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      <p>{t('web.docs.mcpConfig', { companion: m.companion.name })}</p>
      <pre className="docs-code" data-testid="docs-mcp-config" tabIndex={0}>
        <code>{JSON.stringify(clientConfig, null, 2)}</code>
      </pre>
      <p className="muted small">{t('web.docs.mcpNote')}</p>
    </>
  );
}

function Limits({ spec }: { spec: ApiOpenApi }) {
  const { t } = useT();
  const l = spec['x-kawal'].limits;
  const qie = groupInt(Number(BigInt(l.swapMaxAmountWei) / 10n ** 18n));
  return (
    <ul className="docs-list" data-testid="docs-limits">
      <li>{t('web.docs.limitTimeout', { seconds: l.simulateTimeoutSeconds })}</li>
      <li>{t('web.docs.limitData', { kb: Math.floor(l.simulateMaxDataBytes / 1024) })}</li>
      <li>{t('web.docs.limitSwap', { qie, pct: l.swapDefaultSlipBps / 100 })}</li>
      <li>{t('web.docs.limitFeed', { n: l.watchFeedItems, days: l.watchRetentionDays })}</li>
      <li>{t('web.docs.limitOracle', { hours: Math.round(l.oracleMaxAgeSeconds / 3600) })}</li>
    </ul>
  );
}

export function Docs() {
  const { t, locale } = useT();
  const spec = useFetch(openApi, locale, 'openapi');
  // In-app links such as /docs#mcp arrive by history navigation, which does not scroll to the fragment by itself.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);
  const origin = window.location.origin;
  const tarball = `${origin}/sdk/${sdkPackage.name}-${sdkPackage.version}.tgz`;
  const guardZip = `/guard/kawal-guard-${guardManifest.version}.zip`;
  const fromSpec = (render: (s: ApiOpenApi) => ReactNode) =>
    spec.kind === 'done' ? render(spec.data) : <p className={spec.kind === 'error' ? 'docs-note' : 'muted'}>{t(spec.kind === 'error' ? 'web.docs.error' : 'web.docs.loading')}</p>;

  return (
    <div className="page docs">
      <h1>{t('web.docs.title')}</h1>
      <p className="lede">{t('web.docs.lede')}</p>
      <nav className="docs-toc" aria-label={t('web.docs.toc')}>
        {SECTIONS.map((s) => (
          <a key={s} href={'#' + s}>
            {t('web.docs.' + s)}
          </a>
        ))}
      </nav>

      <Section id="guard">
        <p>{t('web.docs.guardLede')}</p>
        <p>
          <a className="btn btn-accent" href={guardZip} download data-testid="docs-guard-download">
            {t('web.docs.guardDownload', { version: guardManifest.version })}
          </a>
        </p>
        <ol className="docs-steps" data-testid="docs-guard-steps">
          {GUARD_STEPS.map((k) => (
            <li key={k}>{t('web.docs.guardSteps.' + k)}</li>
          ))}
        </ol>
        <p className="muted small">{t('web.docs.guardNote')}</p>
        <p className="muted small" data-testid="guard-tried">{t('web.docs.guardTried')}</p>
      </Section>

      <Section id="sdk">
        <p>{t('web.docs.sdkLede')}</p>
        <h3>{t('web.docs.install')}</h3>
        <pre className="docs-code" data-testid="docs-install" tabIndex={0}>
          <code>{`npm install ${sdkPackage.name} viem`}</code>
        </pre>
        <p className="muted small" data-testid="docs-install-site">
          {t('web.docs.installSite')} <code>{`npm install ${tarball} viem`}</code>
        </p>
        <h3>{t('web.docs.cli')}</h3>
        <p>{t('web.docs.cliLede')}</p>
        <pre className="docs-code" data-testid="docs-cli" tabIndex={0}>
          <code>{`npx ${sdkPackage.name} check ${addresses.tokens.qusdc.address}\nnpx ${sdkPackage.name} help`}</code>
        </pre>
        <p>{t('web.docs.example')}</p>
        <pre className="docs-code" tabIndex={0}>
          <code>{example.trim()}</code>
        </pre>
        <p className="muted small">{t('web.docs.exampleNote')}</p>
      </Section>

      <Section id="api">
        <p>
          {t('web.docs.apiLede', { base: origin })}{' '}
          <a href="/openapi.json" className="mono">
            /openapi.json
          </a>
        </p>
        {fromSpec((s) => (
          <ApiList spec={s} />
        ))}
      </Section>

      <Section id="mcp">{fromSpec((s) => <Mcp spec={s} origin={origin} />)}</Section>

      <Section id="contracts">
        <p>{t('web.docs.contractsLede')}</p>
        <h3>{t('web.docs.groupKawal')}</h3>
        <dl className="docs-addr" data-testid="docs-kawal">
          <Address label={t('web.docs.router')} value={addresses.kawal.router} />
          <Address label={t('web.docs.attest')} value={addresses.kawal.attest} />
          <Address label={t('web.docs.lens')} value={addresses.kawal.lens} />
          <Address label={t('web.docs.plansContract')} value={addresses.kawal.plans} />
        </dl>
        <h3>{t('web.docs.groupQie')}</h3>
        <dl className="docs-addr">
          <Address label={t('web.docs.qiedexRouter')} value={addresses.qiedex.router} />
          <Address label={t('web.docs.qiedexFactory')} value={addresses.qiedex.factory} />
          <Address label={t('web.docs.comptroller')} value={addresses.lend.comptroller} />
          <Address label={t('web.docs.names')} value={addresses.names.registry} />
        </dl>
        <h3>{t('web.docs.groupTokens')}</h3>
        <dl className="docs-addr">
          {Object.values(addresses.tokens).map((tok) => (
            <Address key={tok.address} label={tok.symbol} value={tok.address} />
          ))}
        </dl>
      </Section>

      <Section id="trust">
        <p>{t('web.docs.trustLede')}</p>
        {TRUST.map(([group, title]) => (
          <div key={group} className="docs-group">
            <h3>{t('web.docs.' + title)}</h3>
            <ul className="docs-list" data-testid={`docs-trust-${group}`}>
              {judge.trust[group].map((k) => (
                <li key={k}>{t(`web.docs.trustItem.${group}.${k}`, { seconds: DEFAULT_TIMEOUT_MS / 1000 })}</li>
              ))}
            </ul>
            {group === 'chain' && (
              <dl className="docs-addr" data-testid="docs-attester">
                <Address label={t('web.docs.attester')} value={addresses.kawal.attester} />
              </dl>
            )}
          </div>
        ))}
        <p className="muted small" data-testid="docs-security">
          {t('web.docs.trustMore')}{' '}
          <Outbound href={new URL('SECURITY.md', judge.docsBase).href}>
            docs/SECURITY.md
          </Outbound>
        </p>
      </Section>

      <Section id="limits">
        {fromSpec((s) => (
          <Limits spec={s} />
        ))}
        <p>{t('web.docs.plansLede')}</p>
        <p>
          <Link href="/plans" className="btn btn-quiet" data-testid="docs-plans">
            {t('web.docs.plansLink')}
          </Link>
        </p>
      </Section>

      <Section id="keys">
        <p>
          {t('web.docs.keysLede', {
            header: limits.keys.header,
            times: pricing.plans
              .filter((p) => p.price > 0)
              .map((p) => `${t(`web.plans.items.${p.id}.name`)} ${p.limitsTimes}\u00d7`)
              .join(', '),
          })}
        </p>
        <ol className="docs-steps" data-testid="docs-keys">
          <li>{t('web.docs.keysStep.challenge', { minutes: Math.ceil(limits.keys.challengeSeconds / 60) })}</li>
          <li>{t('web.docs.keysStep.sign')}</li>
          <li>{t('web.docs.keysStep.use')}</li>
        </ol>
        <pre className="docs-code" tabIndex={0} data-testid="docs-keys-example">
          <code>{`curl -H "${limits.keys.header}: $KAWAL_KEY" ${origin}/v1/token/<address>`}</code>
        </pre>
      </Section>

      <Section id="limitations">
        <ul className="docs-list">
          {judge.limitations.map((k) => (
            <li key={k}>{t('web.docs.limitation.' + k)}</li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
