// The home page story after the first screen: the gap on QIE (a real RPC answer quoted from docs/MEASURED.md), the
// product at work (demo video and examples), proof on mainnet (two buys KawalRouter refused) and how it works.
import gallery from '../../../../config/gallery.json';
import { explorerTx } from '../lib/chain';
import { examples } from '../lib/examples';
import { shortAddress } from '../lib/format';
import { measuredSection } from '../lib/measured';
import { useT } from '../lib/locale';
import { Icon } from './Icon';
import { Link, Outbound } from './Link';
import { MeasuredFact } from './MeasuredFact';

const fact = (id: string, start: string) => measuredSection(id)?.facts.find((f) => f.startsWith(start));

export function HomeProblem() {
  const { t } = useT();
  const gap = measuredSection('measure-gap');
  const row = gap?.rows[0];
  const count = fact('measure-gap', 'Endpoints without');
  return (
    <section aria-labelledby="problem-h" className="story" data-testid="home-problem">
      <h2 id="problem-h" className="sec-lg">
        {t('web.home.problem.title')}
      </h2>
      <p className="who-lede">{t('web.home.problem.body')}</p>
      {row && (
        <figure className="rpc">
          <pre className="mono">
            <span className="rpc-ask">{t('web.home.problem.ask', { host: row[0] ?? '', block: row[1] ?? '' })}</span>
            {'\n'}
            <span className="rpc-answer" data-testid="home-rpc-answer">
              {row[2]}
            </span>
          </pre>
          {count && (
            <figcaption>
              <MeasuredFact fact={count} />
            </figcaption>
          )}
        </figure>
      )}
      <p className="story-close">{t('web.home.problem.close')}</p>
      <Link href="/judge" className="who-link">
        {t('web.home.problem.check')}
        <Icon name="arrow" size={16} />
      </Link>
    </section>
  );
}

export function HomeProduct() {
  const { t } = useT();
  const { video, poster } = gallery.homeMedia;
  return (
    <section aria-labelledby="product-h" className="story" data-testid="home-product">
      <h2 id="product-h" className="sec-lg">
        {t('web.home.product.title')}
      </h2>
      <p className="who-lede">{t('web.home.product.lede')}</p>
      <figure className="media">
        <video controls preload="none" playsInline poster={poster.src} width={poster.width} height={poster.height} data-testid="home-video">
          <source src={video} type="video/mp4" />
        </video>
        <figcaption>{t('web.home.product.video')}</figcaption>
      </figure>
      <h3 id="ex-h" className="sec">
        {t('web.home.examples')}
      </h3>
      <div className="examples">
        <ul aria-labelledby="ex-h">
          {examples().map((ex) => (
            <li key={ex.key}>
              <Link href={ex.href} className="example" data-testid={'example-' + ex.key}>
                <span className="example-title">{t('web.examples.' + ex.key + '.title')}</span>
                <span className="example-body">{t('web.examples.' + ex.key + '.body')}</span>
                <Icon name="arrow" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function HomeProof() {
  const { t } = useT();
  const calls = fact('measure-mainnet', 'All calls to');
  const { shot } = gallery.homeMedia;
  return (
    <section aria-labelledby="proof-h" className="story" data-testid="home-proof">
      <h2 id="proof-h" className="sec-lg">
        {t('web.home.proof.title')}
      </h2>
      <p className="who-lede">{t('web.home.proof.lede')}</p>
      <ul className="refused">
        {gallery.homeProof.map((r) => (
          <li key={r.hash} data-testid="home-refused">
            <Icon name="danger" size={18} />
            <span className="refused-what">
              <span className="mono">{r.error}</span>
              <span>{t('web.judge.tokens.fixture.' + r.fixture)}</span>
            </span>
            <Outbound href={explorerTx(r.hash)} className="stamp">
              {shortAddress(r.hash)}
              <Icon name="external" size={14} />
            </Outbound>
          </li>
        ))}
      </ul>
      {calls && (
        <p className="story-fact">
          <MeasuredFact fact={calls} />
        </p>
      )}
      <p className="who-lede">
        {t('web.home.proof.oracle')} <Link href="/judge#oracle">{t('web.home.proof.oracleLink')}</Link>
      </p>
      <figure className="media">
        <img src={shot.src} width={shot.width} height={shot.height} alt={t('web.home.proof.shotAlt')} data-testid="home-shot" />
        <figcaption>{t('web.home.proof.shotCaption')}</figcaption>
      </figure>
    </section>
  );
}

const STEPS = ['paste', 'copy', 'explain', 'enforce'] as const;

export function HomeHow() {
  const { t } = useT();
  return (
    <section aria-labelledby="how-h" className="story" data-testid="home-how">
      <h2 id="how-h" className="sec-lg">
        {t('web.home.how.title')}
      </h2>
      <ol className="steps">
        {STEPS.map((s) => (
          <li key={s}>
            <h3>{t(`web.home.how.${s}.title`)}</h3>
            <p>{t(`web.home.how.${s}.body`)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
