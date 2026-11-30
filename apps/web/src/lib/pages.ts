// The document title of each page (decision 0071), from config/pages.json. The server writes the same title into
// the HTML it sends; this keeps it right when the app moves to another page without a reload.
import pages from '../../../../config/pages.json';
import type { Route } from './router';

type Entry = { title: string; whole?: boolean };
type Translate = (key: string, vars?: Record<string, string | number>) => string;

export function pageTitle(route: Route, t: Translate): string {
  const all = pages.pages as Record<string, Entry>;
  const entry = all[route.page] ?? all.notFound!;
  const name = t(entry.title, { address: route.page === 'token' ? route.address : '' });
  return entry.whole ? name : t('web.page.title', { page: name });
}
