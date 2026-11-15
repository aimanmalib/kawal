// Address-or-name search box shared by the read pages (/approvals, /lend). Text comes from `web.<ns>.*`.
import { useState, type FormEvent } from 'react';
import { chain } from '../lib/chain';
import { classify } from '../lib/classify';
import { useT } from '../lib/locale';
import { navigate } from '../lib/router';
import { Icon } from './Icon';

export function OwnerSearch({ ns, initial }: { ns: 'approvals' | 'lend'; initial: string }) {
  const { t } = useT();
  const [value, setValue] = useState(initial);
  const [bad, setBad] = useState(false);
  const id = `${ns}-owner`;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const input = classify(value, chain.tld);
    if (input.kind === 'address' || input.kind === 'name') return navigate(`/${ns}/${input.value}`);
    setBad(true);
    document.getElementById(id)?.focus();
  };
  return (
    <form className="omni" onSubmit={submit} role="search">
      <label htmlFor={id} className="sr-only">
        {t(`web.${ns}.label`)}
      </label>
      <input
        id={id}
        className="input mono"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setBad(false);
        }}
        placeholder={t(`web.${ns}.placeholder`, { tld: chain.tld })}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        aria-invalid={bad || undefined}
        aria-describedby={bad ? `${id}-err` : undefined}
      />
      <button type="submit" className="btn btn-accent">
        {t(`web.${ns}.go`)}
        <Icon name="arrow" />
      </button>
      {bad && (
        <p id={`${id}-err`} className="field-err" role="alert">
          {t(`web.${ns}.invalid`, { tld: chain.tld })}
        </p>
      )}
    </form>
  );
}
