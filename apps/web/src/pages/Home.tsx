// One box: paste an address, a transaction hash, calldata or a `.qie` name and go to the right place.
import { useState, type FormEvent } from 'react';
import { HomeGallery } from '../components/HomeGallery';
import { HomeWho } from '../components/HomeWho';
import { Icon } from '../components/Icon';
import { Link } from '../components/Link';
import { chain } from '../lib/chain';
import { classify } from '../lib/classify';
import { useT } from '../lib/locale';
import { navigate } from '../lib/router';
import { examples } from '../lib/examples';

export function Home() {
  const { t } = useT();
  const [value, setValue] = useState('');
  const [note, setNote] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input = classify(value, chain.tld);
    switch (input.kind) {
      case 'address':
        return navigate('/token/' + input.value);
      case 'calldata':
        return navigate('/tx?data=' + input.value);
      case 'hash':
        return navigate('/tx/' + input.value);
      case 'name':
        return navigate('/approvals/' + input.value);
      case 'empty':
        return setNote(t('web.home.empty'));
      default:
        return setNote(t('web.home.unknown'));
    }
  };

  return (
    <div className="home">
      <h1 className="display">{t('app.tagline')}</h1>
      <p className="lede">{t('web.home.lede')}</p>
      <form className="omni" onSubmit={submit} role="search">
        <label htmlFor="omni" className="sr-only">
          {t('web.home.label')}
        </label>
        <input
          id="omni"
          className="input mono"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setNote(null);
          }}
          placeholder={t('web.home.placeholder', { tld: chain.tld })}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={note ? 'omni-note' : undefined}
        />
        <button type="submit" className="btn btn-accent">
          {t('web.home.go')}
          <Icon name="arrow" />
        </button>
      </form>
      {note && (
        <p id="omni-note" className="note" role="status">
          {note}
        </p>
      )}
      <section aria-labelledby="ex-h" className="examples">
        <h2 id="ex-h" className="sec">{t('web.home.examples')}</h2>
        <ul>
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
      </section>
      <HomeGallery />
      <HomeWho />
    </div>
  );
}
