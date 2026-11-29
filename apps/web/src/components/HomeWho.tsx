// "Who it is for": the four kinds of user, each with the page that serves them, and one sourced real-world case
// of what a forgotten approval cost. The text lives in config/i18n; the source link in config/gallery.json homeStory.
import { Icon, type IconName } from './Icon';
import { Link, Outbound } from './Link';
import { useT } from '../lib/locale';
import { SecHead } from './SecHead';
import gallery from '../../../../config/gallery.json';

const USERS: { key: string; icon: IconName; href: string }[] = [
  { key: 'swapper', icon: 'swap', href: '/swap' },
  { key: 'guard', icon: 'shield', href: '/docs#guard' },
  { key: 'builder', icon: 'code', href: '/docs#sdk' },
  { key: 'agent', icon: 'agent', href: '/docs#mcp' },
];

export function HomeWho() {
  const { t } = useT();
  return (
    <section aria-labelledby="who-h" className="who" data-testid="home-who">
      <SecHead sec="who" />
      <p className="who-lede">{t('web.home.who.lede')}</p>
      <ul className="who-list">
        {USERS.map((u) => (
          <li key={u.key} className="who-row">
            <span className="who-icon">
              <Icon name={u.icon} size={22} />
            </span>
            <div className="who-text">
              <h3>{t(`web.home.who.${u.key}.title`)}</h3>
              <p>{t(`web.home.who.${u.key}.body`)}</p>
              <Link href={u.href} className="who-link">
                {t(`web.home.who.${u.key}.link`)}
                <Icon name="arrow" size={16} />
              </Link>
            </div>
          </li>
        ))}
      </ul>
      <figure className="case" data-testid="home-story">
        <h3>{t('web.home.who.story.title')}</h3>
        <p>{t('web.home.who.story.body')}</p>
        <p className="case-close">{t('web.home.who.story.close')}</p>
        <figcaption className="case-foot">
          <Outbound href={gallery.homeStory.source} className="stamp">
            {t('web.home.who.story.source')}
            <Icon name="external" size={14} />
          </Outbound>
          <Link href="/approvals" className="who-link">
            {t('web.home.who.story.approvals')}
            <Icon name="arrow" size={16} />
          </Link>
        </figcaption>
      </figure>
    </section>
  );
}
