// Text of the built-in preview modal and the wrapper's errors, in English and Malay.
import en from './en.json' with { type: 'json' };
import ms from './ms.json' with { type: 'json' };

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;

const LOCALES: Record<string, Messages> = { en, ms };

/** Translator for `lang` ("en", "ms", "ms-MY"…); unknown languages get English. */
export function translator(lang?: string): (key: MessageKey, params?: Record<string, string | number>) => string {
  const base = (lang ?? 'en').toLowerCase().split('-')[0] ?? 'en';
  const messages = LOCALES[base] ?? en;
  return (key, params = {}) => messages[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
}
