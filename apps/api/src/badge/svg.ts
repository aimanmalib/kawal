// The token badge as SVG (decision 0070): two flat boxes in the shields.io layout, the name on graphite and the verdict
// on its level colour. The colours are the site's (apps/web/src/styles/tokens.css), with dark text on the level colours
// (contrast above 7:1). Every text is escaped. Box widths come from Verdana's advance widths at 11 px, and `textLength`
// fits each text to its box in whatever font the viewer has.
import { escapeHtml } from '../http/web.js';

export type BadgeTone = 'ok' | 'caution' | 'danger' | 'unknown';

export interface Badge {
  /** Left box: the product name. */
  label: string;
  /** Right box: the verdict, or that there is none. */
  value: string;
  /** Tooltip: the verdict with the block it was measured at. */
  title: string;
  tone: BadgeTone;
}

const FILL: Record<BadgeTone, string> = { ok: '#7fdca4', caution: '#f5c453', danger: '#ff7d6e', unknown: '#a9b2ae' };
const LABEL_FILL = '#1d2221';
const LABEL_INK = '#e8ecea';
const VALUE_INK = '#0f1211';
const HEIGHT = 20;
const PAD = 6;

// Verdana at 11 px for a–z; capitals, digits, spaces and the rest fall into the classes below.
const LOWER = [6.7, 6.8, 5.8, 6.8, 6.6, 3.8, 6.8, 7, 3, 3.8, 6.5, 3, 10.6, 7, 6.7, 6.8, 6.8, 4.7, 5.7, 4.4, 7, 6.5, 9, 6.5, 6.5, 5.7];
const UPPER: Record<string, number> = { I: 4.6, J: 5, M: 9.3, W: 10.9 };

/** Width of `text` in Verdana 11 px, rounded up to a whole pixel. */
export function textWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c >= 97 && c <= 122) w += LOWER[c - 97]!;
    else if (c >= 65 && c <= 90) w += UPPER[ch] ?? 7.6;
    else if (c >= 48 && c <= 57) w += 7;
    else if (ch === ' ') w += 3.9;
    else w += c < 128 ? 4.6 : 7;
  }
  return Math.ceil(w);
}

export function badgeSvg(b: Badge): string {
  const lw = textWidth(b.label);
  const vw = textWidth(b.value);
  const left = lw + 2 * PAD;
  const right = vw + 2 * PAD;
  const width = left + right;
  const text = (x: number, ink: string, w: number, s: string) => `<text x="${x}" y="14" fill="${ink}" textLength="${w}">${escapeHtml(s)}</text>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${HEIGHT}" viewBox="0 0 ${width} ${HEIGHT}" role="img" aria-label="${escapeHtml(`${b.label}: ${b.value}`)}">` +
    `<title>${escapeHtml(b.title)}</title>` +
    `<clipPath id="r"><rect width="${width}" height="${HEIGHT}" rx="3"/></clipPath>` +
    `<g clip-path="url(#r)"><rect width="${left}" height="${HEIGHT}" fill="${LABEL_FILL}"/><rect x="${left}" width="${right}" height="${HEIGHT}" fill="${FILL[b.tone]}"/></g>` +
    `<g font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle">` +
    text(left / 2, LABEL_INK, lw, b.label) +
    text(left + right / 2, VALUE_INK, vw, b.value) +
    `</g></svg>`
  );
}
