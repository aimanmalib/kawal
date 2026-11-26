// The pitch deck's one source: deck/kandungan.json (English) and deck/kandungan.ms.json (Malay, slide for slide).
// The deck engine prints docs/deck.pdf from the English file; /pitch renders these same slides.
import en from "../../../../deck/kandungan.json";
import ms from "../../../../deck/kandungan.ms.json";

export interface DeckFigure {
  nilai: string;
  label: string;
}

export interface DeckSlide {
  id: string;
  jenis: "kulit" | "biasa" | "angka";
  tajuk: string;
  kriteria?: string;
  lead?: string;
  poin?: string[];
  angka?: DeckFigure[];
  gambar?: string;
  kapsyen?: string;
  kaki?: string[];
}

export interface Deck {
  tajuk: string;
  bahasa: string;
  label: string;
  slaid: DeckSlide[];
}

const decks: Record<string, Deck> = { en: en as Deck, ms: ms as Deck };

/** The deck in the page language; English for any other. */
export function deckFor(locale: string): Deck {
  return decks[locale] ?? decks.en!;
}

// Slide images are paths relative to deck/; the build turns each one into a hashed asset URL.
const images = import.meta.glob(
  ["../../../../docs/hantar/img/0*.png", "../../../../docs/guide/*.webp", "../../../../deck/img/*.png"],
  {
    eager: true,
    query: "?url",
    import: "default",
  },
) as Record<string, string>;

/** `../docs/guide/en-2-preview.webp` or `img/cover.png` (relative to deck/) → the built asset URL, or null when the file is not bundled. */
export function deckImage(path: string): string | null {
  const fromRepo = path.startsWith("../") ? path.slice(3) : "deck/" + path;
  return images["../../../../" + fromRepo] ?? null;
}

export type TextPart = { text: string } | { href: string };

/** Splits slide text into plain runs and https:// links, the same rule the deck engine uses for the PDF. */
export function linkParts(s: string): TextPart[] {
  const parts: TextPart[] = [];
  let i = 0;
  for (const m of s.matchAll(/https:\/\/[^\s<>"')]+/g)) {
    const href = m[0].replace(/[.,;:]+$/, "");
    if (m.index! > i) parts.push({ text: s.slice(i, m.index) });
    parts.push({ href });
    i = m.index! + href.length;
  }
  if (i < s.length) parts.push({ text: s.slice(i) });
  return parts;
}
