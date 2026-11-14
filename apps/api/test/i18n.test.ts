import { describe, expect, it } from 'vitest';
import { createI18n } from '../src/i18n.js';

const i18n = createI18n({
  en: { greet: 'Hello {name}', only: 'English only', nested: { deep: 'Deep' } },
  ms: { greet: 'Helo {name}', nested: { deep: 'Dalam' } },
});

describe('i18n', () => {
  it('fills placeholders and reads nested keys', () => {
    expect(i18n.translator('ms')('greet', { name: 'Ali' })).toBe('Helo Ali');
    expect(i18n.translator('en')('nested.deep')).toBe('Deep');
  });

  it('falls back to English, then to the key itself', () => {
    expect(i18n.translator('ms')('only')).toBe('English only');
    expect(i18n.translator('ms')('missing.key')).toBe('missing.key');
    expect(i18n.translator('fr')('nested.deep')).toBe('Deep');
  });

  it('leaves unknown placeholders visible', () => {
    expect(i18n.translator('en')('greet')).toBe('Hello {name}');
  });

  it('picks explicit choice, then Accept-Language by weight, then English', () => {
    expect(i18n.pick('ms', 'en')).toBe('ms');
    expect(i18n.pick('xx', 'fr;q=0.9, ms-MY;q=0.8, en;q=0.1')).toBe('ms');
    expect(i18n.pick(undefined, 'ms;q=0, en')).toBe('en');
    expect(i18n.pick(null, 'de')).toBe('en');
    expect(i18n.pick(undefined, undefined)).toBe('en');
  });

  it('refuses a default locale without messages', () => {
    expect(() => createI18n({ ms: {} }, 'en')).toThrow();
  });
});
