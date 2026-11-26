// UI text lives in config/i18n/<locale>.json (shared with the API). English is the default; the choice is kept
// in localStorage and can be forced with ?lang=ms. Missing keys fall back to English, then to the key itself.
import en from '../../../../config/i18n/en.json';
import ms from '../../../../config/i18n/ms.json';

export const catalogs: Record<string, Record<string, unknown>> = { en, ms };
export const locales = Object.keys(catalogs);
export const defaultLocale = 'en';
export type Params = Record<string, string | number>;

export function lookup(tree: unknown, key: string): string | undefined {
  let node: unknown = tree;
  for (const part of key.split('.')) {
    if (!node || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

export function format(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}

export function translate(locale: string, key: string, params?: Params): string {
  const text = lookup(catalogs[locale], key) ?? lookup(catalogs[defaultLocale], key) ?? key;
  return format(text, params);
}

/**
 * The key of a plural form: `<key>.<category>` (Intl.PluralRules: `one`, `other`, …) when the locale has it,
 * else `<key>.other`. Malay has no plural forms, so it always reads `.other`.
 */
export function pluralKey(locale: string, key: string, n: number): string {
  const category = new Intl.PluralRules(locale).select(n);
  return lookup(catalogs[locale], `${key}.${category}`) !== undefined ? `${key}.${category}` : `${key}.other`;
}

export function pickLocale(query: string | null, stored: string | null, browser: readonly string[]): string {
  for (const candidate of [query, stored, ...browser.map((b) => b.slice(0, 2).toLowerCase())]) {
    if (candidate && locales.includes(candidate)) return candidate;
  }
  return defaultLocale;
}
