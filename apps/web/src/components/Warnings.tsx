// Warnings, most severe first. Each level has its own colour, icon shape and written label.
import type { ApiWarning, Level } from '../lib/api';
import { explorerAddress } from '../lib/chain';
import { useT } from '../lib/locale';
import { Icon } from './Icon';
import { Outbound } from './Link';

const order: Record<Level, number> = { danger: 0, caution: 1, info: 2 };

export function LevelBadge({ level, label }: { level: Level; label: string }) {
  return (
    <span className={'level level-' + level}>
      <Icon name={level} size={16} />
      <span>{label}</span>
    </span>
  );
}

export function Warnings({ warnings }: { warnings: ApiWarning[] }) {
  const { t } = useT();
  if (warnings.length === 0) {
    return (
      <p className="calm" data-testid="no-warnings">
        <Icon name="ok" />
        <span>{t('web.preview.noWarnings')}</span>
      </p>
    );
  }
  const sorted = [...warnings].sort((a, b) => order[a.level] - order[b.level]);
  return (
    <ul className="warnings" data-testid="warnings">
      {sorted.map((w, i) => (
        <li key={w.id + i} className={'warning tone-' + w.level}>
          <LevelBadge level={w.level} label={w.levelLabel} />
          <h3>{w.title}</h3>
          <p>{w.detail}</p>
          <p className="warning-meta">
            <span className="mono">{w.id}</span>
            {w.subject && (
              <Outbound href={explorerAddress(w.subject)} className="evidence">
                {t('web.common.evidence')} <Icon name="external" size={14} />
              </Outbound>
            )}
          </p>
        </li>
      ))}
    </ul>
  );
}
