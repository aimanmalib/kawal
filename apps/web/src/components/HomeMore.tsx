// The end of the home page: where use is counted, common questions, and who builds Kawal with its limits.
// Text lives in config/i18n under web.home; links to repository files resolve against config/judge.json docsBase.
import judge from '../../../../config/judge.json';
import { useT } from '../lib/locale';
import { Icon } from './Icon';
import { Link, Outbound } from './Link';

const FAQ = ['funds', 'wallet', 'wrong', 'ai', 'cost'] as const;
const LIMITS = ['block', 'enforced', 'oracle', 'beta'] as const;
const repoFile = (path: string) => new URL(path, judge.docsBase).href;

export function HomeUse() {
  const { t } = useT();
  return (
    <section aria-labelledby="use-h" className="story" data-testid="home-use">
      <h2 id="use-h" className="sec-lg">
        {t('web.home.use.title')}
      </h2>
      <p className="who-lede">{t('web.home.use.body')}</p>
      <Link href="/stats" className="who-link">
        {t('web.home.use.link')}
        <Icon name="arrow" size={16} />
      </Link>
    </section>
  );
}

export function HomeFaq() {
  const { t } = useT();
  return (
    <section aria-labelledby="faq-h" className="story" data-testid="home-faq">
      <h2 id="faq-h" className="sec-lg">
        {t('web.home.faq.title')}
      </h2>
      <div className="faq">
        {FAQ.map((q) => (
          <details key={q}>
            <summary>
              <span>{t(`web.home.faq.${q}.q`)}</span>
              <Icon name="chevron" size={18} />
            </summary>
            <p>{t(`web.home.faq.${q}.a`)}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function HomeBuilt() {
  const { t } = useT();
  return (
    <section aria-labelledby="built-h" className="story" data-testid="home-built">
      <h2 id="built-h" className="sec-lg">
        {t('web.home.built.title')}
      </h2>
      <p className="who-lede">{t('web.home.built.who')}</p>
      <p className="who-lede">{t('web.home.built.ai')}</p>
      <p className="built-links">
        <Outbound href={repoFile('../AI_USAGE.md')} className="who-link">
          {t('web.home.built.aiLink')}
          <Icon name="external" size={14} />
        </Outbound>
        <Link href="/judge" className="who-link">
          {t('web.home.built.judge')}
          <Icon name="arrow" size={16} />
        </Link>
      </p>
      <h3 className="sec">{t('web.home.built.limitsTitle')}</h3>
      <ul className="limits">
        {LIMITS.map((l) => (
          <li key={l}>{t(`web.home.built.limits.${l}`)}</li>
        ))}
      </ul>
      <Outbound href={repoFile('../README.md#limitations')} className="who-link">
        {t('web.home.built.allLimits')}
        <Icon name="external" size={14} />
      </Outbound>
    </section>
  );
}
