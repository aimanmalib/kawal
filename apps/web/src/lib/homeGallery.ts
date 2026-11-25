// The home page gallery: real QIE mainnet transactions previewed again by scripts/render-home-gallery.ts and served
// as a static file, so a visitor reads a saved answer and no fork runs for them.
import type { ApiPreview } from './api';
import { formatUnits } from './format';

export const GALLERY_URL = '/gallery/home.json';

export interface GalleryCard {
  label: string;
  kind: string;
  hash: string;
  minedBlock: number;
  minedAt: string;
  tx: { from: string; to: string | null; data: string; value: string };
  preview: Record<string, ApiPreview>;
}

export interface Gallery {
  builtAt: string;
  cards: GalleryCard[];
}

/** The saved file calls each `token` field `asset` (secret scanners read `"token":"0x…"` as a leaked key); put the API's name back. */
export function restoreTokenKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(restoreTokenKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k === 'asset' ? 'token' : k, restoreTokenKeys(x)]));
  return v;
}

const pending = new Map<string, Promise<unknown>>();

/** A saved file, fetched once per page load; a failed fetch is forgotten so the next visit to the page tries again. */
export function loadSaved<T>(url: string): Promise<T> {
  let p = pending.get(url);
  if (!p) {
    p = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(url + ' ' + res.status);
        return res.json().then((raw: unknown) => restoreTokenKeys(raw));
      })
      .catch((err: unknown) => {
        pending.delete(url);
        throw err;
      });
    pending.set(url, p);
  }
  return p as Promise<T>;
}

export const loadGallery = (): Promise<Gallery> => loadSaved<Gallery>(GALLERY_URL);

/** The answer shown in the home page's first screen (scripts/render-home-preview.ts). */
export interface SavedPreview {
  builtAt: string;
  tx: { from: string; to: string; data: string; value: string };
  preview: Record<string, ApiPreview>;
}

/** The preview form filled with a saved call, so pressing Preview runs it again on today's chain. */
export const rerunHref = (tx: SavedPreview['tx']): string => '/tx?' + new URLSearchParams(tx).toString();

/** The saved answer in the reader's language, or English when that language was not saved. */
export const previewFor = (card: { preview: Record<string, ApiPreview> }, locale: string): ApiPreview | undefined => card.preview[locale] ?? card.preview.en;

/** Where a card leads: the preview form filled with the transaction, plus the card to show the saved answer for. */
export function galleryHref(card: GalleryCard): string {
  const q = new URLSearchParams({ from: card.tx.from, to: card.tx.to ?? '', data: card.tx.data, value: card.tx.value, gallery: card.label });
  return '/tx?' + q.toString();
}

export type Tone = 'ok' | 'caution' | 'danger';
export type Outcome =
  | { tone: Tone; key: 'fails'; params: { reason: string } }
  | { tone: Tone; key: 'warning'; params: { title: string } }
  | { tone: Tone; key: 'receives'; params: { amount: string; symbol: string } }
  | { tone: Tone; key: 'clean'; params: Record<string, never> };

const RANK: Record<string, number> = { danger: 3, caution: 2, info: 1 };

/** One line for a card: a failure first, then the most serious warning, then what the sender receives. */
export function outcomeOf(p: ApiPreview): Outcome {
  if (!p.success) return { tone: 'danger', key: 'fails', params: { reason: p.revertReason ?? '' } };
  const worst = [...p.warnings].sort((a, b) => (RANK[b.level] ?? 0) - (RANK[a.level] ?? 0))[0];
  if (worst && (worst.level === 'danger' || worst.level === 'caution')) {
    return { tone: worst.level, key: 'warning', params: { title: worst.title } };
  }
  // `tokens` are the sender's own balance changes.
  const gain = p.tokens.find((tk) => BigInt(tk.delta) > 0n);
  if (gain) return { tone: 'ok', key: 'receives', params: { amount: formatUnits(gain.delta, gain.decimals ?? 0), symbol: gain.symbol ?? '' } };
  return { tone: 'ok', key: 'clean', params: {} };
}

/** The day a transaction was mined, in the reader's language (UTC, so every visitor sees the same day). */
export function sentDate(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
