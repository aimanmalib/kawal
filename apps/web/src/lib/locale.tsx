// Language context: `t(key, params)` for UI text from config/i18n, and the switch between English and Malay.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { locales, pickLocale, translate, type Params } from './i18n';

const STORAGE_KEY = 'kawal.lang';

interface LocaleValue {
  locale: string;
  setLocale: (l: string) => void;
  t: (key: string, params?: Params) => string;
}

const LocaleContext = createContext<LocaleValue | null>(null);

function readStored(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function initial(): string {
  return pickLocale(new URLSearchParams(window.location.search).get('lang'), readStored(), navigator.languages ?? []);
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setState] = useState(initial);
  const setLocale = useCallback((l: string) => {
    if (!locales.includes(l)) return;
    setState(l);
    try {
      window.localStorage.setItem(STORAGE_KEY, l);
    } catch {
      // Private mode: the choice lasts for this page only.
    }
  }, []);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  const value = useMemo(() => ({ locale, setLocale, t: (key: string, params?: Params) => translate(locale, key, params) }), [locale, setLocale]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useT(): LocaleValue {
  const v = useContext(LocaleContext);
  if (!v) throw new Error('LocaleProvider missing');
  return v;
}
