import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ApiPreview } from '../src/lib/api';
import { galleryHref, outcomeOf, previewFor, restoreTokenKeys, sentDate, type Gallery } from '../src/lib/homeGallery';
import { validate } from '../src/pages/Tx';

const root = join(import.meta.dirname, '..', '..', '..');
const read = <T>(...p: string[]) => JSON.parse(readFileSync(join(root, ...p), 'utf8')) as T;
const base = read<ApiPreview>('e2e', 'fixtures', 'simulate.json');
const config = read<{ homeGallery: { hash: string; label: string; kind: string }[]; homeStory: { source: string; published: string } }>('config', 'gallery.json');
const saved = read<Gallery>('apps', 'web', 'public', 'gallery', 'home.json');
const mainnet = read<{ kawal: { internalWallets: string[] } }>('config', 'mainnet.json');
const catalogs = { en: read<Record<string, unknown>>('config', 'i18n', 'en.json'), ms: read<Record<string, unknown>>('config', 'i18n', 'ms.json') };

const lookup = (cat: Record<string, unknown>, key: string): unknown => key.split('.').reduce<unknown>((n, k) => (n as Record<string, unknown> | undefined)?.[k], cat);
const warning = (level: 'info' | 'caution' | 'danger', title: string) => ({ id: 'R00', level, levelLabel: level, title, detail: '', subject: null, params: {} });
const preview = (over: Partial<ApiPreview>): ApiPreview => ({ ...base, warnings: [], tokens: [], success: true, revertReason: null, ...over });

describe('gallery card outcome', () => {
  it('puts a failure first, with the revert reason as given', () => {
    const o = outcomeOf(preview({ success: false, revertReason: 'QiedexRouter: EXPIRED', warnings: [warning('danger', 'Transaction fails')] }));
    expect(o).toEqual({ tone: 'danger', key: 'fails', params: { reason: 'QiedexRouter: EXPIRED' } });
  });

  it('then the most serious warning, ignoring info', () => {
    const o = outcomeOf(preview({ warnings: [warning('info', 'Note'), warning('caution', 'Owner powers'), warning('danger', 'Unlimited approval')] }));
    expect(o).toEqual({ tone: 'danger', key: 'warning', params: { title: 'Unlimited approval' } });
    expect(outcomeOf(preview({ warnings: [warning('info', 'Note')] })).key).toBe('clean');
  });

  it('then what the sender receives, in whole units', () => {
    const tokens = [{ token: '0x' + '1'.repeat(40), symbol: 'QUSDC', decimals: 6, before: '0', after: '100000000', delta: '100000000', difference: '0' }];
    expect(outcomeOf(preview({ tokens }))).toEqual({ tone: 'ok', key: 'receives', params: { amount: '100', symbol: 'QUSDC' } });
  });
});

describe('saved gallery file', () => {
  it('holds one card per config entry, in order, previewed in both languages', () => {
    expect(saved.cards.map((c) => [c.hash, c.label, c.kind])).toEqual(config.homeGallery.map((e) => [e.hash, e.label, e.kind]));
    for (const card of saved.cards) {
      for (const lang of ['en', 'ms']) {
        expect(card.preview[lang]?.block, card.label + ' ' + lang).toBeGreaterThan(card.minedBlock);
        expect(card.preview[lang]?.from.toLowerCase()).toBe(card.tx.from.toLowerCase());
      }
    }
  });

  it('never shows a transaction from the project\'s own wallets', () => {
    const own = new Set(mainnet.kawal.internalWallets.map((a) => a.toLowerCase()));
    for (const card of saved.cards) expect(own.has(card.tx.from.toLowerCase()), card.label).toBe(false);
  });

  it('has text for every card and kind in both languages', () => {
    for (const lang of ['en', 'ms'] as const) {
      for (const e of config.homeGallery) {
        expect(typeof lookup(catalogs[lang], 'web.home.gallery.items.' + e.label), lang + ' ' + e.label).toBe('string');
        expect(typeof lookup(catalogs[lang], 'web.home.gallery.kinds.' + e.kind), lang + ' ' + e.kind).toBe('string');
      }
    }
  });

  it('opens a filled preview form that passes validation', () => {
    for (const card of saved.cards) {
      const q = new URL(galleryHref(card), 'https://example.test').searchParams;
      expect(q.get('gallery')).toBe(card.label);
      const form = { from: q.get('from') ?? '', to: q.get('to') ?? '', data: q.get('data') ?? '', value: q.get('value') ?? '', assumeFunded: false };
      expect(validate(form), card.label).toEqual({});
    }
  });

  it('stores no "token" key (secret scanners flag it) and gets every one back on load', () => {
    const raw = readFileSync(join(root, 'apps', 'web', 'public', 'gallery', 'home.json'), 'utf8');
    expect(raw).not.toContain('"token"');
    const back = restoreTokenKeys(saved) as Gallery;
    const lend = back.cards.find((c) => c.kind === 'lend')!.preview.en!;
    for (const tk of lend.tokens) expect(tk.token).toMatch(/^0x[0-9a-f]{40}$/);
  });

  it('falls back to English for a language that was not saved, and dates in UTC', () => {
    const card = saved.cards[0]!;
    expect(previewFor(card, 'xx')).toBe(card.preview.en);
    expect(sentDate('2026-11-24T23:30:00.000Z', 'en')).toBe('Nov 24, 2026');
  });

  it('cites a dated https source for the real-world case', () => {
    expect(config.homeStory.source).toMatch(/^https:\/\//);
    expect(config.homeStory.published).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
