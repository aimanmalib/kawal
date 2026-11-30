// What each page is called and says before the app runs (decision 0071), from config/pages.json and the message
// files. The server writes it into the HTML it sends (web.ts): <title>, the description and a summary inside #root for
// readers that do not run JavaScript, such as crawlers and AI tools. Pure: no HTML here, only the text.
import type { Pages } from '../config.js';
import type { Translate } from '../i18n.js';

interface Page {
  name: string;
  re: RegExp | null;
  title: string;
  whole: boolean;
  description: string;
}

export interface PageText {
  /** The document title. */
  title: string;
  /** The page's own name, for the summary's heading. */
  heading: string;
  description: string;
}

/** The pages in file order with their paths compiled; the entry without a path answers every other path. */
export function compilePages(pages: Pages): Page[] {
  return Object.entries(pages.pages).map(([name, p]) => ({
    name,
    re: p.path === null ? null : new RegExp(p.path),
    title: p.title,
    whole: p.whole ?? false,
    description: p.description,
  }));
}

/** Title and description of the page at `path` (no query), in the language of `t`. `symbol` fills {symbol}. */
export function pageText(pages: Page[], path: string, t: Translate, symbol: string): PageText & { name: string } {
  const page = pages.find((p) => p.re?.test(path)) ?? pages.find((p) => p.re === null)!;
  const vars = { address: page.re?.exec(path)?.[1] ?? '', symbol };
  const heading = t(page.title, vars);
  return { name: page.name, title: page.whole ? heading : t('web.page.title', { page: heading }), heading, description: t(page.description, vars) };
}

/** The Kawal contracts a summary lists: label key and address, in config order, leaving out any not deployed. */
export function pageContracts(pages: Pages, kawal: Record<string, unknown>): { label: string; address: string }[] {
  return pages.contracts.flatMap((c) => (typeof kawal[c.key] === 'string' ? [{ label: c.label, address: kawal[c.key] as string }] : []));
}
