// One box: paste an address, a transaction hash, calldata or a `.qie` name and go to the right place. Beside it, a
// saved real answer; below, the story in order: the gap on QIE, the product, proof on mainnet, how it works, who it is
// for, use so far, questions, and who builds it with its limits.
import { useState, type FormEvent } from 'react';
import { HomeFrame } from '../components/HomeFrame';
import { HomeGallery } from '../components/HomeGallery';
import { HomeBuilt, HomeFaq, HomeUse } from '../components/HomeMore';
import { HomeHow, HomeProblem, HomeProduct, HomeProof } from '../components/HomeStory';
import { HomeWho } from '../components/HomeWho';
import { Icon } from '../components/Icon';
import { chain } from '../lib/chain';
import { classify } from '../lib/classify';
import { useT } from '../lib/locale';
import { navigate } from '../lib/router';

const HERO_FACTS = ['copy', 'wallet', 'fee'] as const;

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
      <div className="hero">
        <div className="hero-text">
          <h1 className="display">{t('app.tagline')}</h1>
          <p className="muted">{t('web.home.for')}</p>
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
          <ul className="hero-facts">
            {HERO_FACTS.map((f) => (
              <li key={f}>
                <Icon name="ok" size={18} />
                <span>{t('web.home.hero.facts.' + f)}</span>
              </li>
            ))}
          </ul>
        </div>
        <HomeFrame />
      </div>
      <HomeProblem />
      <HomeProduct />
      <HomeProof />
      <HomeGallery />
      <HomeHow />
      <HomeWho />
      <HomeUse />
      <HomeFaq />
      <HomeBuilt />
    </div>
  );
}
