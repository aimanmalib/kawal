// The home page's first screen shows a real answer, not an empty box: an unlimited approval previewed on QIE mainnet,
// saved by scripts/render-home-preview.ts and read from a static file, so no fork runs for a visitor.
import gallery from '../../../../config/gallery.json';
import { explorerBlock } from '../lib/chain';
import { groupInt, shortAddress } from '../lib/format';
import { loadSaved, previewFor, rerunHref, sentDate, type SavedPreview } from '../lib/homeGallery';
import { useT } from '../lib/locale';
import { useFetch } from '../lib/useFetch';
import { Icon } from './Icon';
import { Mark } from './Mark';
import { Link, Outbound } from './Link';
import { LevelBadge } from './Warnings';

const SPENDER_AT = 10; // approve(address spender, uint256 amount): the spender is the first argument.
const ADDRESS = /0x[0-9a-fA-F]{40}/g;
/** A narrow frame shows each full address in the API's text in its short form, so no line breaks inside one. */
const shortenAddresses = (text: string) => text.replace(ADDRESS, (a) => shortAddress(a));

export function HomeFrame() {
  const { t, locale } = useT();
  const saved = useFetch(() => loadSaved<SavedPreview>(gallery.homePreview), 'all', 'home-preview');
  const host = typeof window === 'undefined' ? '' : window.location.host;

  return (
    <figure className="answer-frame" data-testid="home-preview">
      <div className="frame-bar" aria-hidden="true">
        <Mark size={14} />
        <span className="mono">{host}/tx</span>
      </div>
      <div className="frame-body">
        {saved.kind === 'loading' && <p className="muted">{t('web.home.hero.loading')}</p>}
        {saved.kind === 'error' && <p className="note">{t('web.home.hero.error')}</p>}
        {saved.kind === 'done' && <Answer saved={saved.data} locale={locale} />}
      </div>
      {saved.kind === 'done' && (
        <figcaption className="frame-caption">
          {t('web.home.hero.caption', { date: sentDate(saved.data.builtAt, locale) })}{' '}
          <Link href={rerunHref(saved.data.tx)} className="who-link" data-testid="home-preview-rerun">
            {t('web.home.hero.rerun')}
            <Icon name="arrow" size={16} />
          </Link>
        </figcaption>
      )}
    </figure>
  );
}

function Answer({ saved, locale }: { saved: SavedPreview; locale: string }) {
  const { t } = useT();
  const p = previewFor(saved, locale);
  if (!p) return null;
  const symbol = p.names[saved.tx.to.toLowerCase()] ?? shortAddress(saved.tx.to);
  const spender = '0x' + saved.tx.data.slice(SPENDER_AT + 24, SPENDER_AT + 64);
  const dangers = p.warnings.filter((w) => w.level === 'danger');
  return (
    <>
      <p className="frame-ask">{t('web.home.hero.ask', { symbol })}</p>
      <p className="frame-call mono">approve({shortAddress(spender)}, {t('web.home.hero.unlimited')})</p>
      <p className="frame-verdict" data-testid="home-preview-verdict">
        <Icon name="danger" size={20} />
        <span>{t('web.home.hero.verdict', { count: dangers.length })}</span>
      </p>
      <ul className="frame-warnings">
        {dangers.map((w) => (
          <li key={w.id}>
            <LevelBadge level={w.level} label={w.levelLabel} />
            <strong>{w.title}</strong>
            <span>{shortenAddresses(w.detail)}</span>
          </li>
        ))}
      </ul>
      <Outbound href={explorerBlock(p.block)} className="stamp">
        {t('web.common.atBlock', { block: groupInt(p.block) })}
      </Outbound>
    </>
  );
}
