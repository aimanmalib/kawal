// The home page gallery: real mainnet transactions other people sent, each previewed again and saved by
// scripts/render-home-gallery.ts. A card opens the preview form with the saved answer already shown.
import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { Link } from './Link';
import { groupInt, shortAddress } from '../lib/format';
import { galleryHref, loadGallery, outcomeOf, previewFor, sentDate, type Gallery } from '../lib/homeGallery';
import { useT } from '../lib/locale';

const ICON = { ok: 'ok', caution: 'caution', danger: 'danger' } as const;

export function HomeGallery() {
  const { t, locale } = useT();
  const [state, setState] = useState<{ kind: 'loading' } | { kind: 'done'; g: Gallery } | { kind: 'error' }>({ kind: 'loading' });
  useEffect(() => {
    let live = true;
    loadGallery().then(
      (g) => live && setState({ kind: 'done', g }),
      () => live && setState({ kind: 'error' }),
    );
    return () => {
      live = false;
    };
  }, []);

  return (
    <section aria-labelledby="gallery-h" className="gallery" data-testid="home-gallery">
      <h2 id="gallery-h" className="sec-lg">
        {t('web.home.gallery.title')}
      </h2>
      <p className="who-lede">{t('web.home.gallery.lede')}</p>
      {state.kind === 'loading' && <p className="muted">{t('web.home.gallery.loading')}</p>}
      {state.kind === 'error' && <p className="note">{t('web.home.gallery.error')}</p>}
      {state.kind === 'done' && (
        <ul className="gallery-list">
          {state.g.cards.map((card) => {
            const p = previewFor(card, locale);
            if (!p) return null;
            const o = outcomeOf(p);
            return (
              <li key={card.label}>
                <Link href={galleryHref(card)} className={'shot shot-' + o.tone} data-testid={'gallery-' + card.label}>
                  <span className="shot-meta">
                    <span>{t('web.home.gallery.kinds.' + card.kind)}</span>
                    <span className="mono">{shortAddress(card.hash)}</span>
                  </span>
                  <span className="shot-title">{t('web.home.gallery.items.' + card.label)}</span>
                  <span className="shot-outcome">
                    <Icon name={ICON[o.tone]} size={18} />
                    <span>{t('web.home.gallery.outcome.' + o.key, o.params)}</span>
                  </span>
                  <span className="shot-foot">
                    <span>{t('web.home.gallery.sent', { date: sentDate(card.minedAt, locale) })}</span>
                    <span className="stamp">{t('web.common.atBlock', { block: groupInt(p.block) })}</span>
                  </span>
                  <span className="shot-open">
                    {t('web.home.gallery.open')}
                    <Icon name="arrow" size={16} />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
