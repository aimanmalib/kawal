// Message lookup for English (default) and Malay. All user-facing text comes from config/i18n/*.json.
import type { Messages } from './config.js';

export type Translate = (key: string, vars?: Record<string, string | number>) => string;

function lookup(messages: Messages, key: string): string | undefined {
  let node: string | Messages | undefined = messages;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

function fill(text: string, vars: Record<string, string | number> = {}): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

export interface I18n {
  locales: string[];
  defaultLocale: string;
  /** Picks a supported locale from an explicit choice, then Accept-Language, then the default. */
  pick(explicit?: string | null, acceptLanguage?: string | null): string;
  translator(locale: string): Translate;
}

export function createI18n(dicts: Record<string, Messages>, defaultLocale = 'en'): I18n {
  const locales = Object.keys(dicts).sort();
  const fallback = dicts[defaultLocale];
  if (!fallback) throw new Error(`default locale "${defaultLocale}" has no messages`);
  const supported = (tag: string | null | undefined): string | undefined => {
    const base = tag?.trim().toLowerCase().split(/[-_]/)[0];
    return base && dicts[base] ? base : undefined;
  };
  return {
    locales,
    defaultLocale,
    pick(explicit, acceptLanguage) {
      const chosen = supported(explicit);
      if (chosen) return chosen;
      const ranked = (acceptLanguage ?? '')
        .split(',')
        .map((part) => {
          const [tag, ...params] = part.split(';');
          const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
          return { tag, q: q ? Number(q.slice(2)) || 0 : 1 };
        })
        .filter((r) => r.q > 0)
        .sort((a, b) => b.q - a.q);
      for (const r of ranked) {
        const hit = supported(r.tag);
        if (hit) return hit;
      }
      return defaultLocale;
    },
    translator(locale) {
      const messages = dicts[locale] ?? fallback;
      return (key, vars) => fill(lookup(messages, key) ?? lookup(fallback, key) ?? key, vars);
    },
  };
}
