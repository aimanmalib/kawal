// Kawal Watch in Telegram (decision 0074): /watch, /unwatch and /watches parsed in private chats and groups, the
// per-chat limits, the alert text in English and Malay, the poll loop on a fake API and clock (a new alert is sent once,
// the cursor moves, /unwatch stops it), and the same round trip through the real public Watch API routes.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createI18n } from '../src/i18n.js';
import { ChatLimiter, handleUpdate, loadBotConfig, parseMessage, type BotDeps } from '../src/bot/telegram.js';
import { BotWatchStore, createWatchApi, formatAlert, pollLoop, pollWatches, type FeedItem, type PollDeps, type PollResult, type WatchApi, type WatchDeps } from '../src/bot/watches.js';
import { WatchStore } from '../src/watch/store.js';

const config = loadConfig();
const i18n = createI18n(config.i18n);
const cfg = loadBotConfig(new URL('../../../config', import.meta.url).pathname);
const en = i18n.translator('en');
const ms = i18n.translator('ms');
const EXPLORER = config.mainnet.explorer.url;
const OWNER = '0x1111111111111111111111111111111111111111';
const ALICE = '0x2222222222222222222222222222222222222222';
const TX = '0x' + 'ab'.repeat(32);

const item = (id: number, over: Partial<FeedItem> = {}): FeedItem => ({
  id,
  code: 'A2',
  tx: TX,
  link: `${EXPLORER}/tx/${TX}`,
  title: `Outgoing QIE transfer number ${id}`,
  level: 'info',
  ...over,
});

/** The Watch API as the bot sees it, in memory: subscriptions, their delete tokens and their feeds (newest first). */
function fakeApi() {
  const subs = new Map<string, { address: string; token: string; items: FeedItem[] }>();
  const calls = { create: 0, remove: 0, feed: 0 };
  let next = 0;
  let answer: Awaited<ReturnType<WatchApi['create']>> | Error | null = null;
  const api: WatchApi = {
    async create(target) {
      calls.create++;
      if (answer instanceof Error) throw answer;
      if (answer) return answer;
      next++;
      const id = `sub${next}`.padEnd(16, '0');
      const address = target.endsWith('.qie') ? ALICE : target;
      subs.set(id, { address, token: `token-${next}`, items: [] });
      return { ok: true, id, address, name: target.endsWith('.qie') ? target : null, token: `token-${next}` };
    },
    async remove(id, token) {
      calls.remove++;
      return subs.get(id)?.token === token && subs.delete(id);
    },
    async feed(id) {
      calls.feed++;
      const sub = subs.get(id);
      return sub ? { ok: true, items: [...sub.items].reverse() } : { ok: false, status: 404 };
    },
  };
  return { api, subs, calls, refuse: (a: typeof answer) => (answer = a) };
}

function setup(over: Partial<WatchDeps['cfg']> = {}, api?: WatchApi) {
  const fake = fakeApi();
  let clock = 1_700_000_000_000;
  const store = new BotWatchStore(':memory:');
  const watch: WatchDeps = { cfg: { ...cfg.watch, ...over }, store, api: api ?? fake.api, explorer: EXPLORER, siteBase: cfg.siteBase, now: () => clock };
  const sent: { chat: number; text: string }[] = [];
  const send = async (chat: number, text: string) => void sent.push({ chat, text });
  const translator = (locale: string) => i18n.translator(locale);
  const d: BotDeps = {
    cfg,
    pick: (code) => i18n.pick(code ?? null, null),
    translator,
    limiter: new ChatLimiter(cfg.perChatPerMinute, () => clock),
    lookup: async () => ({ ok: false, status: 0 }),
    send,
    typing: async () => undefined,
    watch,
  };
  const poll: PollDeps = { ...watch, translator, send };
  return { fake, store, d, sent, poll, tick: (ms: number) => (clock += ms), alerts: () => sent.filter((m) => /Kawal (Watch|Pantau):/.test(m.text)) };
}

const msg = (text: string, chat = 42, type = 'private', language_code = 'en') => ({ update_id: 1, message: { chat: { id: chat, type }, text, from: { language_code } } });

describe('parseMessage: watch commands', () => {
  it('reads /watch with an address or a name, /unwatch with or without one, and /watches', () => {
    const upper = OWNER.replace(/1/g, 'A').replace('0xA', '0x1');
    expect(parseMessage(`/watch ${upper}`, 'KawalQIEBot', true)).toEqual({ kind: 'watch', target: upper.toLowerCase() });
    expect(parseMessage('/watch Alice.qie', 'KawalQIEBot', true)).toEqual({ kind: 'watch', target: 'alice.qie' });
    expect(parseMessage('/unwatch', 'KawalQIEBot', true)).toEqual({ kind: 'unwatch', target: null });
    expect(parseMessage(`/unwatch ${OWNER}`, 'KawalQIEBot', true)).toEqual({ kind: 'unwatch', target: OWNER });
    expect(parseMessage('/watches', 'KawalQIEBot', true)).toEqual({ kind: 'watches' });
  });

  it('answers in groups only when addressed to this bot or to every bot, and explains a bad argument', () => {
    expect(parseMessage(`/watch@KawalQIEBot ${OWNER}`, 'KawalQIEBot', false)).toEqual({ kind: 'watch', target: OWNER });
    expect(parseMessage(`/watch ${OWNER}`, 'KawalQIEBot', false)).toEqual({ kind: 'watch', target: OWNER });
    expect(parseMessage('/watches@kawalqiebot', 'KawalQIEBot', false)).toEqual({ kind: 'watches' });
    expect(parseMessage(`/watch@OtherBot ${OWNER}`, 'KawalQIEBot', false)).toEqual({ kind: 'ignore' });
    expect(parseMessage('/unwatch@OtherBot', 'KawalQIEBot', false)).toEqual({ kind: 'ignore' });
    for (const bad of ['/watch', '/watch 0x1234', `/watch ${OWNER} ${ALICE}`, '/watch hello', '/unwatch 0x12', `/watches ${OWNER}`]) {
      expect(parseMessage(bad, 'KawalQIEBot', true)).toEqual({ kind: 'watchUsage' });
    }
  });
});

describe('/watch, /unwatch, /watches', () => {
  it('starts a watch through the API, lists it, refuses a second time, and /unwatch deletes the subscription', async () => {
    const s = setup();
    await handleUpdate(msg(`/watch ${OWNER}`), s.d);
    expect(s.sent.at(-1)!.text).toBe(`${en('bot.watch.now', { address: OWNER })} ${en('bot.watch.added', { seconds: cfg.watch.pollSeconds })}`);
    expect(s.store.list(42)).toMatchObject([{ address: OWNER, subId: 'sub1000000000000', token: 'token-1', cursor: 0, locale: 'en' }]);
    await handleUpdate(msg(`/watch ${OWNER}`), s.d);
    expect(s.sent.at(-1)!.text).toBe(en('bot.watch.already', { address: OWNER }));
    await handleUpdate(msg('/watches'), s.d);
    expect(s.sent.at(-1)!.text).toBe([en('bot.watch.list', { count: 1, limit: cfg.watch.maxPerChat }), `• ${OWNER}`, '', en('bot.watch.listEnd')].join('\n'));
    await handleUpdate(msg(`/unwatch ${ALICE}`), s.d);
    expect(s.sent.at(-1)!.text).toBe(en('bot.watch.notWatched', { address: ALICE }));
    await handleUpdate(msg(`/unwatch ${OWNER}`), s.d);
    expect(s.sent.at(-1)!.text).toBe(en('bot.watch.removed', { address: OWNER }));
    expect([s.fake.calls.create, s.fake.calls.remove, s.fake.subs.size, s.store.list(42).length]).toEqual([1, 1, 0, 0]);
    await handleUpdate(msg('/watches'), s.d);
    expect(s.sent.at(-1)!.text).toBe(en('bot.watch.none'));
  });

  it('watches a .qie name by its address, and a name for an address already watched makes no second watch', async () => {
    const s = setup();
    await handleUpdate(msg('/watch alice.qie', 7, 'private', 'ms'), s.d);
    expect(s.sent.at(-1)!.text).toContain(`alice.qie (${ALICE})`);
    expect(s.store.list(7)).toMatchObject([{ address: ALICE, name: 'alice.qie', locale: 'ms' }]);
    await handleUpdate(msg(`/watch ${ALICE}`, 7), s.d);
    expect(s.sent.at(-1)!.text).toBe(en('bot.watch.already', { address: `alice.qie (${ALICE})` }));
    await handleUpdate(msg(`/watch ${ALICE}`, 8), s.d);
    await handleUpdate(msg('/watch alice.qie', 8), s.d);
    expect(s.sent.at(-1)!.text).toBe(en('bot.watch.already', { address: ALICE }));
    expect(s.fake.subs.size).toBe(1);
    await handleUpdate(msg('/unwatch alice.qie', 7), s.d);
    expect(s.sent.at(-1)!.text).toBe(en('bot.watch.removed', { address: `alice.qie (${ALICE})` }));
  });

  it('shares one subscription per address between chats and deletes it with the last watch', async () => {
    const s = setup();
    await handleUpdate(msg(`/watch ${OWNER}`, 1), s.d);
    s.fake.subs.get('sub1000000000000')!.items.push(item(5));
    await pollWatches(s.poll);
    await handleUpdate(msg(`/watch ${OWNER}`, -100200300400, 'group'), s.d);
    expect(s.fake.calls.create).toBe(1);
    expect(s.store.get(-100200300400, OWNER)).toMatchObject({ subId: 'sub1000000000000', cursor: 5 });
    s.fake.subs.get('sub1000000000000')!.items.push(item(6));
    await pollWatches(s.poll);
    expect(s.alerts().map((m) => `${m.chat} ${m.text.split('\n')[1]}`)).toEqual(['1 Outgoing QIE transfer number 5', '-100200300400 Outgoing QIE transfer number 6', '1 Outgoing QIE transfer number 6']);
    await handleUpdate(msg('/unwatch', 1), s.d);
    expect(s.sent.at(-1)!.text).toBe(en('bot.watch.removedAll', { count: 1 }));
    expect([s.fake.calls.remove, s.fake.subs.size]).toEqual([0, 1]);
    await handleUpdate(msg('/unwatch', -100200300400, 'group'), s.d);
    expect([s.fake.calls.remove, s.fake.subs.size]).toEqual([1, 0]);
  });

  it('passes on why the API refused, says when the daily limit is used, and points to the Watch page when it is down', async () => {
    const s = setup();
    s.fake.refuse({ ok: false, status: 400, message: 'Give a wallet address (0x + 40 hex characters) or a name.qie that is registered.' });
    await handleUpdate(msg('/watch nobody.qie'), s.d);
    expect(s.sent.at(-1)!.text).toBe('Kawal could not watch that: Give a wallet address (0x + 40 hex characters) or a name.qie that is registered.');
    s.fake.refuse({ ok: false, status: 429, message: 'This network made 10 subscriptions in the last 24 hours. Try again tomorrow.' });
    await handleUpdate(msg(`/watch ${OWNER}`), s.d);
    expect(s.sent.at(-1)!.text).toBe(en('bot.watch.daily', { url: `${cfg.siteBase}/watch` }));
    s.fake.refuse(new Error('timeout'));
    await handleUpdate(msg(`/watch ${OWNER}`), s.d);
    expect(s.sent.at(-1)!.text).toBe(en('bot.watch.unavailable', { url: `${cfg.siteBase}/watch` }));
    expect(s.store.list(42)).toEqual([]);
  });

  it('says what a watch keeps in /start and /help, and that the commands are off when watches are switched off', async () => {
    const s = setup();
    await handleUpdate(msg('/start'), s.d);
    await handleUpdate(msg('/help', 42, 'private', 'ms'), s.d);
    expect(s.sent[0]!.text).toContain(en('bot.privacy'));
    expect(s.sent[0]!.text).toContain('never will');
    expect(s.sent[1]!.text).toContain(ms('bot.privacy'));
    expect(ms('bot.privacy')).toContain('/unwatch');
    const off = setup();
    off.d.cfg = { ...cfg, watch: { ...cfg.watch, enabled: false } };
    await handleUpdate(msg(`/watch ${OWNER}`), off.d);
    await handleUpdate(msg('/help'), off.d);
    expect(off.sent[0]!.text).toBe(en('bot.watch.off', { url: `${cfg.siteBase}/watch` }));
    expect(off.sent[1]!.text).toBe(en('bot.help'));
    expect(off.fake.calls.create).toBe(0);
  });
});

describe('limits', () => {
  it('stops a chat at maxPerChat watches and at the per-minute limit, without asking the API', async () => {
    const s = setup();
    const addresses = Array.from({ length: cfg.watch.maxPerChat + 1 }, (_, i) => '0x' + String(i + 1).padStart(40, '0'));
    for (const a of addresses) await handleUpdate(msg(`/watch ${a}`), s.d);
    expect(s.sent.at(-1)!.text).toBe(en('bot.watch.full', { limit: cfg.watch.maxPerChat }));
    expect(s.fake.calls.create).toBe(cfg.watch.maxPerChat);
    for (let i = cfg.watch.maxPerChat + 1; i < cfg.perChatPerMinute; i++) await handleUpdate(msg(`/watch ${addresses[0]}`), s.d);
    await handleUpdate(msg(`/watch ${addresses[0]}`), s.d);
    expect(s.sent.at(-1)!.text).toBe(en('bot.tooMany'));
    await handleUpdate(msg('/watches'), s.d);
    expect(s.sent.at(-1)!.text.split('\n')).toHaveLength(cfg.watch.maxPerChat + 3);
  });

  it('sends at most alertsPerPoll alerts to a chat in a round, oldest first, and sums up the rest with the explorer link', async () => {
    const s = setup();
    await handleUpdate(msg(`/watch ${OWNER}`), s.d);
    const extra = 2;
    const n = cfg.watch.alertsPerPoll + extra;
    s.fake.subs.get('sub1000000000000')!.items.push(...Array.from({ length: n }, (_, i) => item(i + 1)));
    expect(await pollWatches(s.poll)).toEqual({ sent: cfg.watch.alertsPerPoll, unread: 0, dropped: 0 });
    expect(s.alerts().map((m) => m.text.split('\n')[1])).toEqual(Array.from({ length: cfg.watch.alertsPerPoll }, (_, i) => `Outgoing QIE transfer number ${i + 1}`));
    expect(s.sent.at(-1)!.text).toBe(en('bot.watch.more', { count: extra, address: OWNER, url: `${EXPLORER}/address/${OWNER}` }));
    expect(s.store.get(42, OWNER)!.cursor).toBe(n);
    const before = s.sent.length;
    expect(await pollWatches(s.poll)).toEqual({ sent: 0, unread: 0, dropped: 0 });
    expect(s.sent.length).toBe(before);
  });
});

describe('formatAlert', () => {
  it('says what happened, the address and the transaction link, in English', () => {
    const a1 = item(3, { code: 'A1', level: 'danger', title: 'New approval on token 0xT: 0xS may now spend from 0xO. Flags: R01, R02' });
    expect(formatAlert(a1, { address: ALICE, name: 'alice.qie' }, en, cfg.siteBase)).toBe(
      `⛔ Kawal Watch: alice.qie (${ALICE})\nNew approval on token 0xT: 0xS may now spend from 0xO. Flags: R01, R02\nTransaction: ${EXPLORER}/tx/${TX}`,
    );
  });

  it('writes in Malay, and links the Watch page when the alert has no transaction', () => {
    const a3 = item(4, { code: 'A3', level: 'caution', tx: null, link: `${EXPLORER}/block/9`, title: 'Kesihatan QIELend 0x1 ialah 1.1, di bawah 1.25' });
    expect(formatAlert(a3, { address: OWNER, name: null }, ms, cfg.siteBase)).toBe(`⚠️ Kawal Pantau: ${OWNER}\nKesihatan QIELend 0x1 ialah 1.1, di bawah 1.25\nHalaman Pantau: ${cfg.siteBase}/watch`);
    expect(formatAlert(item(5), { address: OWNER, name: null }, ms, cfg.siteBase)).toBe(`🔔 Kawal Pantau: ${OWNER}\nOutgoing QIE transfer number 5\nTransaksi: ${EXPLORER}/tx/${TX}`);
  });
});

describe('poll loop', () => {
  it('on a fake clock: waits pollSeconds, sends a new alert once, moves the cursor, and /unwatch stops it', async () => {
    const s = setup();
    await handleUpdate(msg(`/watch ${OWNER}`), s.d);
    const sub = s.fake.subs.get('sub1000000000000')!;
    const waits: number[] = [];
    const results: (PollResult | Error)[] = [];
    const cursors: number[] = [];
    const between = [
      () => undefined,
      () => void sub.items.push(item(7, { title: 'Outgoing QIE transfer from 0x1111 to 0x9999' })),
      () => undefined,
      async () => {
        await handleUpdate(msg('/unwatch'), s.d);
        sub.items.push(item(8));
      },
    ];
    let round = 0;
    const sleep = async (ms: number) => {
      waits.push(ms);
      s.tick(ms);
      cursors.push(s.store.get(42, OWNER)?.cursor ?? -1);
      await between[round++]!();
    };
    await pollLoop(s.poll, sleep, (r) => results.push(r), () => round < between.length);
    expect(waits).toEqual(between.map(() => cfg.watch.pollSeconds * 1000));
    expect(results).toEqual([0, 1, 0, 0].map((sent) => ({ sent, unread: 0, dropped: 0 })));
    expect(cursors).toEqual([0, 0, 7, 7]);
    expect(s.alerts()).toEqual([{ chat: 42, text: `🔔 Kawal Watch: ${OWNER}\nOutgoing QIE transfer from 0x1111 to 0x9999\nTransaction: ${EXPLORER}/tx/${TX}` }]);
    expect([s.store.all(), s.fake.subs.size]).toEqual([[], 0]);
  });

  it('keeps the cursor when Telegram fails, tries again next round, and drops the watches of a chat that blocked the bot', async () => {
    const s = setup();
    await handleUpdate(msg(`/watch ${OWNER}`, 5), s.d);
    await handleUpdate(msg(`/watch ${ALICE}`, 6), s.d);
    s.fake.subs.get('sub1000000000000')!.items.push(item(1));
    s.fake.subs.get('sub2000000000000')!.items.push(item(2));
    const failing: PollDeps = {
      ...s.poll,
      send: async (chat) => {
        throw new Error(chat === 5 ? 'sendMessage: Too Many Requests: retry after 3' : 'sendMessage: Forbidden: bot was blocked by the user');
      },
    };
    expect(await pollWatches(failing)).toEqual({ sent: 0, unread: 0, dropped: 1 });
    expect(s.store.get(5, OWNER)!.cursor).toBe(0);
    expect(s.store.list(6)).toEqual([]);
    expect(s.fake.subs.has('sub2000000000000')).toBe(false);
    expect(await pollWatches(s.poll)).toEqual({ sent: 1, unread: 0, dropped: 0 });
    s.fake.subs.delete('sub1000000000000');
    expect(await pollWatches(s.poll)).toEqual({ sent: 0, unread: 1, dropped: 0 });
    expect(s.store.list(5)).toHaveLength(1);
  });

  it('keeps watches in a file across restarts when given a data folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kawal-bot-'));
    try {
      const file = join(dir, 'telegram-bot.sqlite');
      const first = new BotWatchStore(file);
      first.add({ chat: 42, address: OWNER, name: null, subId: 'sub1000000000000', token: 'token-1', cursor: 3, locale: 'ms', created: 1 });
      first.close();
      const again = new BotWatchStore(file);
      expect(again.list(42)).toEqual([{ chat: 42, address: OWNER, name: null, subId: 'sub1000000000000', token: 'token-1', cursor: 3, locale: 'ms', created: 1 }]);
      again.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('through the public Watch API', () => {
  it('subscribes like the /watch page, gets the alert in the chat language once, and /unwatch deletes the subscription', async () => {
    const apiStore = new WatchStore(':memory:');
    const app = buildApp({ config, watch: { store: apiStore } });
    const viaApp = async (url: string, init: RequestInit = {}) => {
      const u = new URL(url);
      const res = await app.inject({
        method: (init.method ?? 'GET') as 'GET' | 'POST' | 'DELETE',
        url: u.pathname + u.search,
        headers: init.headers as Record<string, string>,
        ...(typeof init.body === 'string' ? { payload: init.body } : {}),
      });
      return new Response(res.statusCode === 204 ? null : res.body, { status: res.statusCode, headers: { 'content-type': String(res.headers['content-type'] ?? 'text/plain') } });
    };
    const s = setup({}, createWatchApi(cfg.apiBase, {}, 5000, viaApp));
    await handleUpdate(msg(`/watch ${OWNER}`, 42, 'private', 'ms'), s.d);
    const row = s.store.get(42, OWNER)!;
    expect(apiStore.get(row.subId)).toMatchObject({ address: OWNER, webhook: null });
    apiStore.addAlerts([{ subId: row.subId, code: 'A2', block: 9, tx: TX, key: '0', params: { from: OWNER, to: ALICE, token: null, amount: '1', tokenId: null } }]);
    await pollWatches(s.poll);
    await pollWatches(s.poll);
    expect(s.alerts()).toEqual([{ chat: 42, text: `🔔 Kawal Pantau: ${OWNER}\nPindahan QIE keluar dari ${OWNER} ke ${ALICE}\nTransaksi: ${EXPLORER}/tx/${TX}` }]);
    await handleUpdate(msg(`/unwatch ${OWNER}`, 42, 'private', 'ms'), s.d);
    expect(s.sent.at(-1)!.text).toBe(ms('bot.watch.removed', { address: OWNER }));
    expect(apiStore.get(row.subId)).toBeNull();
    expect((await app.inject({ url: `/v1/watch/${row.subId}/feed` })).statusCode).toBe(404);
    await app.close();
    apiStore.close();
  });
});
