// /pitch (PRD 8.4): the eight-slide deck. Slide order and points come from config/judge.json, text from the
// i18n files, numbers from docs/MEASURED.md and /v1/stats, transaction hashes from config/mainnet.json. On
// screen the slides stack (phones scroll); in print each slide is one 16:9 page, which is how the PDF is made.
import judge from '../../../../config/judge.json';
import mainnet from '../../../../config/mainnet.json';
import measure from '../../../../config/measure.json';
import { usageStats } from '../lib/api';
import { explorerTx } from '../lib/chain';
import { groupInt } from '../lib/format';
import { measuredSection, parseTarget } from '../lib/measured';
import { useT } from '../lib/locale';
import { useFetch } from '../lib/useFetch';
import { MeasuredFact } from '../components/MeasuredFact';
import { WhoBuilt } from '../components/WhoBuilt';

interface Slide {
  id: string;
  points: string[];
  measured?: string;
  evidence?: boolean;
  stats?: boolean;
  /** MEASURED.md section with the 90-day targets: the same set as the README. */
  milestones?: string;
  /** The 'Who built this' box with the AI disclosure, the same one /judge shows. */
  who?: boolean;
}

const slides = judge.slides as Slide[];

function Measured({ id }: { id: string }) {
  const s = measuredSection(id);
  if (!s) return null;
  return (
    <ul className="slide-facts mono">
      {s.facts.map((f) => (
        <li key={f}>
          <MeasuredFact fact={f} />
        </li>
      ))}
    </ul>
  );
}

/** The 90-day targets from MEASURED.md, worded in the page language; the numbers stay those of the one section. */
function Targets({ id }: { id: string }) {
  const { t } = useT();
  const s = measuredSection(id);
  if (!s) return null;
  const rows = s.facts.map((f) => parseTarget(f, measure.milestones.items));
  if (rows.some((r) => r === null)) return <Measured id={id} />;
  return (
    <ul className="slide-facts mono" data-testid="pitch-targets">
      {rows.map((r) =>
        r ? (
          <li key={r.id}>
            {t('web.pitch.numbers.targetLine', {
              label: t('web.pitch.numbers.targets.' + r.id),
              now: r.now === null ? t('web.pitch.numbers.notMeasured') : groupInt(r.now),
              target: groupInt(r.target),
            })}
            {r.fromMinimum ? ' ' + t('web.pitch.numbers.targetMinimum') : ''}
          </li>
        ) : null,
      )}
    </ul>
  );
}

function Evidence() {
  const { t } = useT();
  const { rejected, guarded } = mainnet.kawal.evidence;
  if (!rejected && !guarded) return <p className="slide-note">{t('web.pitch.enforce.pending')}</p>;
  return (
    <ul className="slide-facts mono">
      {[
        ['refused', rejected],
        ['guarded', guarded],
      ].map(([k, h]) =>
        h ? (
          <li key={k}>
            {t('web.judge.rejected.' + k)}: <a href={explorerTx(h)}>{h}</a>
          </li>
        ) : null,
      )}
    </ul>
  );
}

function Usage() {
  const { t, locale } = useT();
  const s = useFetch(usageStats, locale, 'stats');
  if (s.kind !== 'done') return null;
  // One line, not a row per counter: the numbers slide must keep to its 16:9 frame next to the targets.
  const counts = Object.entries(s.data.counters)
    .map(([kind, n]) => `${t('web.stats.counters.' + kind)}: ${groupInt(n)}`)
    .join('; ');
  return (
    <ul className="slide-facts mono" data-testid="pitch-usage">
      <li>{s.data.since ? `${t('web.pitch.numbers.since', { day: s.data.since })}. ${counts}` : t('web.stats.nothingYet')}</li>
    </ul>
  );
}

export function Pitch() {
  const { t } = useT();
  return (
    <div className="pitch">
      <h1 className="pitch-title">{t('web.pitch.label')}</h1>
      {slides.map((s, i) => (
        <section key={s.id} className="slide" aria-labelledby={'slide-' + s.id} data-testid="slide">
          <p className="slide-n mono">
            {String(i + 1).padStart(2, '0')} / {String(slides.length).padStart(2, '0')} · Kawal
          </p>
          <h2 id={'slide-' + s.id}>{t('web.pitch.' + s.id + '.title')}</h2>
          {s.who && <WhoBuilt />}
          {s.points.length > 0 && (
            <ul className="slide-points">
              {s.points.map((p) => (
                <li key={p}>{t('web.pitch.' + s.id + '.' + p)}</li>
              ))}
            </ul>
          )}
          <div className={s.milestones ? 'slide-cols' : 'slide-body'}>
            <div>
              {s.evidence && <Evidence />}
              {s.measured && <Measured id={s.measured} />}
              {s.stats && <Usage />}
            </div>
            {s.milestones && (
              <div>
                <h3>{t('web.pitch.' + s.id + '.milestonesTitle')}</h3>
                <Targets id={s.milestones} />
              </div>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
