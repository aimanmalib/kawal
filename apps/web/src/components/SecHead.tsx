// A home-page section heading with its small mono tag: the interface the section is about (an RPC method, an API
// route, a contract function or a page), so the label carries a fact rather than repeating the heading.
import { useT } from '../lib/locale';

export function SecHead({ sec }: { sec: string }) {
  const { t } = useT();
  return (
    <div className="sec-head">
      <p className="sec-tag mono">{t(`web.home.${sec}.tag`)}</p>
      <h2 id={`${sec === 'useSoFar' ? 'use' : sec}-h`} className="sec-lg">
        {t(`web.home.${sec}.title`)}
      </h2>
    </div>
  );
}
