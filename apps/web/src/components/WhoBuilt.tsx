// "Who built this": the person behind Kawal, their public profiles and the AI disclosure. /judge and /pitch both
// render this one box, so the disclosure is the same text everywhere (web.common.aiDisclosure, which matches
// docs/hantar/POLISI-AI.md). The name and links come from config/team.json.
import { Icon } from './Icon';
import { Outbound } from './Link';
import { useT } from '../lib/locale';
import team from '../../../../config/team.json';

export function WhoBuilt() {
  const { t } = useT();
  return (
    <section className="who-built" aria-labelledby="who-built-h" data-testid="who-built">
      <div className="who-built-person">
        <h3 id="who-built-h" className="who-built-title">
          {t('web.common.whoBuilt.title')}
        </h3>
        <p className="who-built-name">{team.name}</p>
        <p className="who-built-role">{t('web.common.whoBuilt.role')}</p>
        <ul className="who-built-links" aria-label={t('web.common.whoBuilt.links')}>
          {team.links.map((l) => (
            <li key={l.id} className="who-built-link">
              <span className="who-built-site">{t('web.common.whoBuilt.' + l.id)}</span>
              <Outbound href={l.href}>
                {l.label}
                <Icon name="external" size={14} />
              </Outbound>
            </li>
          ))}
        </ul>
      </div>
      <div className="who-built-ai">
        <p className="who-built-ai-title">{t('web.common.whoBuilt.aiTitle')}</p>
        <p data-testid="ai-disclosure">{t('web.common.aiDisclosure')}</p>
      </div>
    </section>
  );
}
