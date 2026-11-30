// Kawal Watch alerts in Telegram (decision 0074). /watch subscribes a chat to an address through the public Watch API
// (POST /v1/watch, the call the /watch page makes); the bot then polls that subscription's feed and sends each new alert
// to the chat in the chat's language; /unwatch deletes the subscription with its delete token. One subscription serves
// every chat that watches the same address by its 0x form. Per watch the bot keeps the chat id, the address (and the
// .qie name it was asked with), the subscription id and delete token, the last alert sent and the chat's language.
import { DatabaseSync } from 'node:sqlite';
import type { Translate } from '../i18n.js';

export interface WatchConfig {
  enabled: boolean;
  maxPerChat: number;
  pollSeconds: number;
  alertsPerPoll: number;
}

export interface WatchRow {
  chat: number;
  address: string;
  name: string | null;
  subId: string;
  token: string;
  /** The newest alert (feed item id) this chat has had, or skipped, for this address. */
  cursor: number;
  locale: string;
  created: number;
}

interface DbRow {
  chat: number;
  address: string;
  name: string | null;
  sub_id: string;
  token: string;
  cursor: number;
  locale: string;
  created: number;
}

const toRow = (r: DbRow): WatchRow => ({ chat: r.chat, address: r.address, name: r.name, subId: r.sub_id, token: r.token, cursor: r.cursor, locale: r.locale, created: r.created });

/** The bot's watches in one SQLite file (or `:memory:` when the bot has no data folder). */
export class BotWatchStore {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS watches (chat INTEGER NOT NULL, address TEXT NOT NULL, name TEXT, sub_id TEXT NOT NULL,
        token TEXT NOT NULL, cursor INTEGER NOT NULL, locale TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (chat, address));
      CREATE INDEX IF NOT EXISTS watches_sub ON watches (sub_id);
    `);
  }

  close(): void {
    this.db.close();
  }

  list(chat: number): WatchRow[] {
    return (this.db.prepare('SELECT * FROM watches WHERE chat = ? ORDER BY created, address').all(chat) as unknown as DbRow[]).map(toRow);
  }

  all(): WatchRow[] {
    return (this.db.prepare('SELECT * FROM watches ORDER BY sub_id, chat').all() as unknown as DbRow[]).map(toRow);
  }

  get(chat: number, address: string): WatchRow | null {
    const r = this.db.prepare('SELECT * FROM watches WHERE chat = ? AND address = ?').get(chat, address) as DbRow | undefined;
    return r ? toRow(r) : null;
  }

  /** A subscription another chat already made for this address, and the newest alert any chat had from it. */
  shared(address: string): { subId: string; token: string; cursor: number } | null {
    const r = this.db.prepare('SELECT sub_id, token, MAX(cursor) AS cursor FROM watches WHERE address = ? GROUP BY sub_id ORDER BY MIN(created) LIMIT 1').get(address) as
      | { sub_id: string; token: string; cursor: number }
      | undefined;
    return r ? { subId: r.sub_id, token: r.token, cursor: r.cursor } : null;
  }

  /** false when this chat already watches the address. */
  add(row: WatchRow): boolean {
    const res = this.db
      .prepare('INSERT OR IGNORE INTO watches (chat, address, name, sub_id, token, cursor, locale, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(row.chat, row.address, row.name, row.subId, row.token, row.cursor, row.locale, row.created);
    return res.changes === 1;
  }

  setCursor(chat: number, address: string, cursor: number): void {
    this.db.prepare('UPDATE watches SET cursor = MAX(cursor, ?) WHERE chat = ? AND address = ?').run(cursor, chat, address);
  }

  /** Removes the given watches; returns the subscriptions no chat uses any more, to delete through the API. */
  remove(rows: WatchRow[]): { subId: string; token: string }[] {
    const gone = new Map<string, string>();
    for (const r of rows) {
      this.db.prepare('DELETE FROM watches WHERE chat = ? AND address = ?').run(r.chat, r.address);
      gone.set(r.subId, r.token);
    }
    return [...gone]
      .filter(([subId]) => (this.db.prepare('SELECT COUNT(*) AS n FROM watches WHERE sub_id = ?').get(subId) as { n: number }).n === 0)
      .map(([subId, token]) => ({ subId, token }));
  }
}

export interface FeedItem {
  id: number;
  code: string;
  tx: string | null;
  link: string;
  title: string;
  level: string;
}

export type Created = { ok: true; id: string; address: string; name: string | null; token: string } | { ok: false; status: number; message?: string };
export type Feed = { ok: true; items: FeedItem[] } | { ok: false; status: number };

/** The three public Watch API calls the bot makes, the same ones the /watch page makes. */
export interface WatchApi {
  create(target: string, locale: string): Promise<Created>;
  remove(subId: string, token: string): Promise<boolean>;
  feed(subId: string, locale: string): Promise<Feed>;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** The Watch API over HTTP. `headers` are sent on every call (the internal marker for the project's own tests). */
export function createWatchApi(apiBase: string, headers: Record<string, string>, timeoutMs: number, fetchFn: Fetch = fetch): WatchApi {
  const url = (path: string, locale: string) => new URL(`${path}?lang=${encodeURIComponent(locale)}`, apiBase).href;
  const call = (path: string, locale: string, init: RequestInit = {}) =>
    fetchFn(url(path, locale), { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) }, signal: AbortSignal.timeout(timeoutMs) });
  return {
    async create(target, locale) {
      const res = await call('/v1/watch', locale, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: target }) });
      const body = (await res.json().catch(() => ({}))) as { id?: string; address?: string; name?: string | null; token?: string; message?: string };
      if (res.status === 201 && body.id && body.address && body.token) return { ok: true, id: body.id, address: body.address, name: body.name ?? null, token: body.token };
      return { ok: false, status: res.status, message: body.message };
    },
    async remove(subId, token) {
      const res = await call(`/v1/watch/${encodeURIComponent(subId)}`, 'en', { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
      return res.status === 204;
    },
    async feed(subId, locale) {
      const res = await call(`/v1/watch/${encodeURIComponent(subId)}/feed`, locale);
      if (!res.ok) return { ok: false, status: res.status };
      const body = (await res.json()) as { items?: FeedItem[] };
      return { ok: true, items: Array.isArray(body.items) ? body.items : [] };
    },
  };
}

export interface WatchDeps {
  cfg: WatchConfig;
  store: BotWatchStore;
  api: WatchApi;
  /** Block explorer base, for the "more alerts" line (the explorer's page of the address). */
  explorer: string;
  siteBase: string;
  now: () => number;
}

const label = (r: Pick<WatchRow, 'address' | 'name'>) => (r.name ? `${r.name} (${r.address})` : r.address);
const ICON: Record<string, string> = { danger: '⛔', caution: '⚠️' };

/** One alert: what happened (the feed title, already in the chat's language), the address and a link. */
export function formatAlert(item: FeedItem, row: Pick<WatchRow, 'address' | 'name'>, t: Translate, siteBase: string): string {
  const link = item.tx ? t('bot.watch.tx', { url: item.link }) : t('bot.watch.page', { url: new URL('/watch', siteBase).href });
  return [`${ICON[item.level] ?? '🔔'} ${t('bot.watch.alert', { address: label(row) })}`, item.title, link].join('\n');
}

export type WatchAsked = { kind: 'watch'; target: string } | { kind: 'unwatch'; target: string | null } | { kind: 'watches' };

/** Answers /watch, /unwatch and /watches for one chat; the reply text. */
export async function answerWatch(asked: WatchAsked, chat: number, locale: string, t: Translate, d: WatchDeps): Promise<string> {
  const { store, cfg } = d;
  const mine = store.list(chat);
  if (asked.kind === 'watches') {
    if (mine.length === 0) return t('bot.watch.none');
    return [t('bot.watch.list', { count: mine.length, limit: cfg.maxPerChat }), ...mine.map((r) => `• ${label(r)}`), '', t('bot.watch.listEnd')].join('\n');
  }
  if (asked.kind === 'unwatch') {
    const rows = asked.target === null ? mine : mine.filter((r) => r.address === asked.target || r.name === asked.target);
    if (rows.length === 0) return asked.target === null ? t('bot.watch.none') : t('bot.watch.notWatched', { address: asked.target });
    await forget(rows, d);
    return asked.target === null ? t('bot.watch.removedAll', { count: rows.length }) : t('bot.watch.removed', { address: label(rows[0]!) });
  }
  const known = mine.find((r) => r.address === asked.target || r.name === asked.target);
  if (known) return t('bot.watch.already', { address: label(known) });
  if (mine.length >= cfg.maxPerChat) return t('bot.watch.full', { limit: cfg.maxPerChat });
  const added = t('bot.watch.added', { seconds: cfg.pollSeconds });
  const shared = /^0x[0-9a-f]{40}$/.test(asked.target) ? store.shared(asked.target) : null;
  if (shared) {
    store.add({ chat, address: asked.target, name: null, subId: shared.subId, token: shared.token, cursor: shared.cursor, locale, created: d.now() });
    return `${t('bot.watch.now', { address: asked.target })} ${added}`;
  }
  const made = await d.api.create(asked.target, locale).catch((): Created => ({ ok: false, status: 0 }));
  if (!made.ok) {
    if (made.status === 429) return t('bot.watch.daily', { url: new URL('/watch', d.siteBase).href });
    if (made.message && ((made.status >= 400 && made.status < 500) || made.status === 503)) return t('bot.watch.refused', { message: made.message });
    return t('bot.watch.unavailable', { url: new URL('/watch', d.siteBase).href });
  }
  const row: WatchRow = { chat, address: made.address, name: made.name, subId: made.id, token: made.token, cursor: 0, locale, created: d.now() };
  if (!store.add(row)) {
    // A name that resolves to an address this chat already watches: drop the subscription just made.
    await d.api.remove(made.id, made.token).catch(() => false);
    return t('bot.watch.already', { address: label(store.get(chat, made.address) ?? row) });
  }
  return `${t('bot.watch.now', { address: label(row) })} ${added}`;
}

/** Removes watches here, then deletes through the API each subscription no chat uses any more. */
export async function forget(rows: WatchRow[], d: Pick<WatchDeps, 'store' | 'api'>): Promise<void> {
  for (const sub of d.store.remove(rows)) await d.api.remove(sub.subId, sub.token).catch(() => false);
}

export interface PollDeps extends WatchDeps {
  translator: (locale: string) => Translate;
  send: (chatId: number, text: string) => Promise<void>;
}

export interface PollResult {
  sent: number;
  /** Feeds that could not be read this round (they are read again next round). */
  unread: number;
  /** Chats whose watches were removed because Telegram refuses to send to them (the bot was blocked or removed). */
  dropped: number;
}

/**
 * One round: reads each subscription's feed once per language, sends every chat the alerts newer than its cursor, at
 * most `alertsPerPoll` per chat, and one summary line per address for the rest. The cursor moves only past what was
 * sent or summed up, so an alert that could not be sent is tried again next round.
 */
export async function pollWatches(d: PollDeps): Promise<PollResult> {
  const result: PollResult = { sent: 0, unread: 0, dropped: 0 };
  const groups = new Map<string, WatchRow[]>();
  for (const row of d.store.all()) {
    const key = `${row.subId} ${row.locale}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const budget = new Map<number, number>();
  const more = new Map<number, { row: WatchRow; count: number; last: number }[]>();
  const blocked = new Set<number>();
  // Telegram answers 403 Forbidden when the bot was blocked or removed from the chat, and "chat not found" (or the
  // supergroup move) when the chat no longer exists under that id: such a chat's watches are removed. Any other
  // failure (a timeout, 429 Too Many Requests) leaves the cursor where it is, for the next round.
  const deliver = async (chat: number, text: string): Promise<boolean> => {
    try {
      await d.send(chat, text);
      return true;
    } catch (err) {
      if (/forbidden|chat not found|upgraded to a supergroup/i.test((err as Error).message)) blocked.add(chat);
      return false;
    }
  };
  for (const rows of groups.values()) {
    const first = rows[0]!;
    const feed = await d.api.feed(first.subId, first.locale).catch((): Feed => ({ ok: false, status: 0 }));
    if (!feed.ok) {
      result.unread++;
      continue;
    }
    const items = [...feed.items].sort((a, b) => a.id - b.id);
    const t = d.translator(first.locale);
    for (const row of rows) {
      const fresh = items.filter((i) => i.id > row.cursor);
      for (const [n, item] of fresh.entries()) {
        if (blocked.has(row.chat) || d.store.get(row.chat, row.address)?.subId !== row.subId) break;
        const used = budget.get(row.chat) ?? 0;
        if (used >= d.cfg.alertsPerPoll) {
          more.set(row.chat, [...(more.get(row.chat) ?? []), { row, count: fresh.length - n, last: fresh.at(-1)!.id }]);
          break;
        }
        if (!(await deliver(row.chat, formatAlert(item, row, t, d.siteBase)))) break;
        budget.set(row.chat, used + 1);
        d.store.setCursor(row.chat, row.address, item.id);
        result.sent++;
      }
    }
  }
  for (const [chat, list] of more) {
    if (blocked.has(chat)) continue;
    const t = d.translator(list[0]!.row.locale);
    const lines = list.map(({ row, count }) => t('bot.watch.more', { count, address: label(row), url: `${d.explorer}/address/${row.address}` }));
    if (await deliver(chat, lines.join('\n'))) for (const { row, last } of list) d.store.setCursor(chat, row.address, last);
  }
  for (const chat of blocked) {
    await forget(d.store.list(chat), d);
    result.dropped++;
  }
  return result;
}

/** Polls every `pollSeconds` while `running()` holds. `sleep` is passed in so tests drive the loop on a fake clock. */
export async function pollLoop(d: PollDeps, sleep: (ms: number) => Promise<void>, report: (r: PollResult | Error) => void, running: () => boolean = () => true): Promise<void> {
  while (running()) {
    await sleep(d.cfg.pollSeconds * 1000);
    await pollWatches(d).then(report, report);
  }
}
