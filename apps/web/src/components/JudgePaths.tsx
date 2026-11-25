// The four ways into /judge (config/judge.json `paths`): watch, check without a wallet, try it, read the code.
// Each route lists where it leads; a judge picks one by the time and the tools they have.
import judge from '../../../../config/judge.json';
import { examples } from '../lib/examples';
import { useT } from '../lib/locale';
import { Link, Outbound } from './Link';

interface PathLink {
  id: string;
  href: string;
}

/** `example:<key>` = one of the home examples; `repo:<path>` = the public repository; a file or `#` anchor = plain link. */
export function pathHref(href: string): { href: string; kind: 'app' | 'out' | 'plain' } {
  if (href.startsWith('example:')) return { href: examples().find((e) => e.key === href.slice(8))?.href ?? '/', kind: 'app' };
  if (href.startsWith('repo:')) return { href: judge.repo + href.slice(5), kind: 'out' };
  if (/^https?:/.test(href)) return { href, kind: 'out' };
  if (href.startsWith('#') || /\.[a-z0-9]+$/i.test(href)) return { href, kind: 'plain' };
  return { href, kind: 'app' };
}

function PathAnchor({ link, label }: { link: PathLink; label: string }) {
  const h = pathHref(link.href);
  if (h.kind === 'out') return <Outbound href={h.href}>{label}</Outbound>;
  if (h.kind === 'plain') return <a href={h.href}>{label}</a>;
  return <Link href={h.href}>{label}</Link>;
}

export function JudgePaths() {
  const { t } = useT();
  return (
    <section className="judge-paths" aria-labelledby="judge-paths-h" data-testid="judge-paths">
      <h2 id="judge-paths-h">{t('web.judge.paths.title')}</h2>
      <ul className="paths">
        {judge.paths.map((p) => (
          <li key={p.id} className="path" data-testid={'judge-path-' + p.id}>
            <span className="path-letter mono" aria-hidden="true">
              {p.letter}
            </span>
            <div className="path-body">
              <h3>
                <span className="sr-only">{p.letter}. </span>
                {t('web.judge.paths.' + p.id + '.name')}
              </h3>
              <p>{t('web.judge.paths.' + p.id + '.body')}</p>
              <ul className="path-links">
                {p.links.map((l) => (
                  <li key={l.id}>
                    <PathAnchor link={l} label={t('web.judge.paths.' + p.id + '.' + l.id)} />
                  </li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
