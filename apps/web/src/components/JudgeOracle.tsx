// /judge "How the QIE Oracle guards every swap": the price check quoted from KawalRouter's committed source (the same
// file the explorer verified), the QIE Oracle feed the router reads, and one mainnet buy in which the check ran.
// Numbers come from docs/MEASURED.md (scripts/measure-oracle.ts), addresses from config/mainnet.json.
import routerSource from '../../../../contracts/src/KawalRouter.sol?raw';
import judge from '../../../../config/judge.json';
import mainnet from '../../../../config/mainnet.json';
import { explorerAddress, explorerTx } from '../lib/chain';
import { functionExcerpt } from '../lib/source';
import { useT } from '../lib/locale';
import { Outbound } from './Link';

const SOURCE_PATH = 'contracts/src/KawalRouter.sol';

export function JudgeOracle() {
  const { t } = useT();
  const { router, evidence } = mainnet.kawal;
  const excerpt = functionExcerpt(routerSource, judge.oracle.function);
  const feeds = Object.entries(mainnet.oracle.tokenFeeds).map(([token, feed]) => ({
    symbol: mainnet.tokens[token as keyof typeof mainnet.tokens].symbol,
    feed,
    address: mainnet.oracle.feeds[feed as keyof typeof mainnet.oracle.feeds],
  }));
  return (
    <>
      {excerpt && (
        <figure className="oracle-src" data-testid="judge-oracle-source">
          <pre className="docs-code mono" tabIndex={0} aria-label={t('web.judge.oracle.sourceLabel')}>
            <code>{excerpt.text}</code>
          </pre>
          <figcaption>
            {t('web.judge.oracle.lines', { file: SOURCE_PATH, start: String(excerpt.start), end: String(excerpt.end) })}{' '}
            <Outbound href={explorerAddress(router) + judge.oracle.explorerTab}>{t('web.judge.oracle.verified')}</Outbound>
            {' · '}
            <Outbound href={`${judge.repo}/blob/main/${SOURCE_PATH}#L${excerpt.start}-L${excerpt.end}`}>{t('web.judge.oracle.repo')}</Outbound>
          </figcaption>
        </figure>
      )}
      <dl className="docs-addr" data-testid="judge-oracle-feeds">
        {feeds.map((f) => (
          <div key={f.symbol}>
            <dt>{t('web.judge.oracle.feed', { token: f.symbol, feed: f.feed })}</dt>
            <dd className="mono">
              <Outbound href={explorerAddress(f.address)}>{f.address}</Outbound>
            </dd>
          </div>
        ))}
        <div>
          <dt>{t('web.judge.oracle.ran')}</dt>
          <dd className="mono">{evidence.guarded ? <Outbound href={explorerTx(evidence.guarded)}>{evidence.guarded}</Outbound> : null}</dd>
        </div>
      </dl>
    </>
  );
}
