// Alert feeds (PRD 4.8): JSON for programs, Atom for feed readers. Text comes from the i18n files; every
// value placed in XML is escaped (token addresses only, never on-chain names, but escaping is unconditional).
import type { Translate } from '../i18n.js';
import { escapeHtml } from '../http/web.js';
import type { AlertRow } from './store.js';

export interface FeedItem {
  id: number;
  code: string;
  block: number;
  tx: string | null;
  link: string;
  title: string;
  level: string;
  params: AlertRow['params'];
  created: string;
}

export function alertTitle(a: AlertRow, t: Translate): string {
  const p = Object.fromEntries(Object.entries(a.params).map(([k, v]) => [k, v === null ? '' : String(v)]));
  if (a.code === 'A5') p.devPct = (Number(a.params.devBps) / 100).toFixed(2);
  if (a.code === 'A4') {
    p.fromText = t(`token.verdict.${a.params.from}`);
    p.toText = t(`token.verdict.${a.params.to}`);
  }
  const key = a.code === 'A2' && a.params.token === null ? 'A2native' : a.code === 'A3' && a.params.shortfallUsd ? 'A3shortfall' : a.code;
  const title = t(`watch.alerts.${key}`, p);
  return a.code === 'A1' && a.params.flags ? `${title}. ${t('watch.flags', { flags: String(a.params.flags) })}` : title;
}

export function feedItems(rows: AlertRow[], t: Translate, explorer: string): FeedItem[] {
  return rows.map((a) => ({
    id: a.seq,
    code: a.code,
    block: a.block,
    tx: a.tx,
    link: a.tx ? `${explorer}/tx/${a.tx}` : `${explorer}/block/${a.block}`,
    title: alertTitle(a, t),
    level: typeof a.params.level === 'string' ? a.params.level : a.code === 'A5' || a.code === 'A6' ? 'caution' : 'info',
    params: a.params,
    created: new Date(a.created).toISOString(),
  }));
}

export function atom(opts: { id: string; title: string; self: string; updated: number; items: FeedItem[] }): string {
  const x = escapeHtml;
  const entries = opts.items
    .map(
      (i) => `  <entry>
    <id>${x(`${opts.id}:${i.id}`)}</id>
    <title>${x(i.title)}</title>
    <updated>${i.created}</updated>
    <link href="${x(i.link)}"/>
    <category term="${x(i.code)}"/>
    <summary>${x(`${i.code} · block ${i.block}${i.tx ? ` · ${i.tx}` : ''}`)}</summary>
  </entry>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>${x(opts.id)}</id>
  <title>${x(opts.title)}</title>
  <updated>${new Date(opts.updated).toISOString()}</updated>
  <link rel="self" href="${x(opts.self)}"/>
${entries}
</feed>
`;
}
