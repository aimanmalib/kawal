// Process entry for kawal-bot (decision 0067): long-polls Telegram for messages to @KawalQIEBot and answers each
// token address with the report from the public Kawal API, the same one the site shows. The only secret is the bot
// token in KAWAL_TELEGRAM_TOKEN; without it the process logs once and idles, so a host without a bot runs unchanged.
// Logs carry what was asked and how long it took, never a chat id or message text.
// Kawal Watch in chats (decision 0074): watches live in KAWAL_BOT_DATA_DIR/telegram-bot.sqlite, or in memory (lost on
// restart) when that variable is unset; a loop polls each watch's public feed every `watch.pollSeconds`.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defaultConfigDir, loadConfig } from './config.js';
import { createI18n } from './i18n.js';
import { ChatLimiter, handleUpdate, loadBotConfig, type Lookup, type Report, type Update } from './bot/telegram.js';
import { BotWatchStore, createWatchApi, pollLoop, type PollResult, type WatchDeps } from './bot/watches.js';

const log = (msg: string, extra: Record<string, unknown> = {}) => process.stdout.write(JSON.stringify({ time: new Date().toISOString(), msg, ...extra }) + '\n');
const token = process.env.KAWAL_TELEGRAM_TOKEN?.trim();
// Touched after every poll (and every minute when idle); the container's health check reads its age (deploy/compose.yaml).
const HEARTBEAT = '/tmp/kawal-bot-heartbeat';
const beat = () => writeFileSync(HEARTBEAT, String(Date.now()));
beat();
if (!token) {
  log('no KAWAL_TELEGRAM_TOKEN: the Telegram bot is off');
  setInterval(beat, 60_000);
} else {
  const configDir = defaultConfigDir();
  const cfg = loadBotConfig(configDir);
  const config = loadConfig(configDir);
  const i18n = createI18n(config.i18n);
  // KAWAL_BOT_INTERNAL=1 marks the bot's API calls as the project's own (for the project's tests of the bot), so they
  // are not counted on /stats. Unset in normal running: people's checks through the bot are real use.
  const own: Record<string, string> = process.env.KAWAL_BOT_INTERNAL === '1' ? { [config.limits.stats.internalHeader]: '1' } : {};
  const tg = async <T>(method: string, body: Record<string, unknown>, timeoutMs = 15_000): Promise<T> => {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const answer = (await res.json()) as { ok: boolean; result?: T; description?: string };
    if (!answer.ok) throw new Error(`${method}: ${answer.description ?? res.status}`);
    return answer.result as T;
  };
  const lookup = async (address: string, locale: string): Promise<Lookup> => {
    const res = await fetch(new URL(`/v1/token/${address}?lang=${locale}`, cfg.apiBase), { headers: own, signal: AbortSignal.timeout(cfg.requestTimeoutMs) });
    if (res.ok) return { ok: true, report: (await res.json()) as Report };
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    return { ok: false, status: res.status, message: body.message };
  };
  const send = async (chatId: number, text: string) => void (await tg('sendMessage', { chat_id: chatId, text, link_preview_options: { is_disabled: true } }));
  const translator = (locale: string) => i18n.translator(locale);
  let watch: WatchDeps | undefined;
  if (cfg.watch.enabled) {
    const dir = process.env.KAWAL_BOT_DATA_DIR?.trim();
    let store: BotWatchStore;
    try {
      store = new BotWatchStore(dir ? join(dir, 'telegram-bot.sqlite') : ':memory:');
      if (!dir) log('no KAWAL_BOT_DATA_DIR: watches are kept in memory and lost when the bot restarts');
    } catch (err) {
      // A data folder that cannot be written must not stop token checks: keep watches in memory and say so.
      log('watch store not opened: watches are kept in memory and lost when the bot restarts', { error: (err as Error).message });
      store = new BotWatchStore(':memory:');
    }
    watch = {
      cfg: cfg.watch,
      store,
      api: createWatchApi(cfg.apiBase, own, cfg.requestTimeoutMs),
      explorer: config.mainnet.explorer.url,
      siteBase: cfg.siteBase,
      now: Date.now,
    };
    const polled = { ...watch, translator, send };
    let unread = 0;
    const report = (r: PollResult | Error) => {
      if (r instanceof Error) log('watch poll failed', { error: r.message.replace(token, '<token>') });
      else if (r.sent || r.dropped || r.unread !== unread) log('watch poll', { ...r });
      if (!(r instanceof Error)) unread = r.unread;
    };
    void pollLoop(polled, (ms) => new Promise((ok) => setTimeout(ok, ms)), report);
  }
  const deps = {
    cfg,
    pick: (code: string | undefined) => i18n.pick(code ?? null, null),
    translator,
    limiter: new ChatLimiter(cfg.perChatPerMinute),
    lookup,
    send,
    typing: async (chatId: number) => void (await tg('sendChatAction', { chat_id: chatId, action: 'typing' })),
    watch,
  };

  // The bot's profile in every language Kawal has: commands, description and short description from config/i18n.
  const describe = async () => {
    for (const locale of i18n.locales) {
      const t = i18n.translator(locale);
      const language_code = locale === i18n.defaultLocale ? undefined : locale;
      const names = cfg.watch.enabled ? ['check', 'watch', 'watches', 'unwatch', 'help', 'start'] : ['check', 'help', 'start'];
      const commands = names.map((command) => ({ command, description: t(`bot.commands.${command}`) }));
      await tg('setMyCommands', { commands, ...(language_code ? { language_code } : {}) });
      await tg('setMyDescription', { description: t('bot.description'), ...(language_code ? { language_code } : {}) });
      await tg('setMyShortDescription', { short_description: t('bot.shortDescription'), ...(language_code ? { language_code } : {}) });
    }
  };
  describe().then(
    () => log('bot profile set', { locales: i18n.locales }),
    (err: Error) => log('bot profile not set', { error: err.message }),
  );

  let offset = 0;
  let busy = 0;
  const run = async () => {
    for (;;) {
      try {
        const updates = await tg<Update[]>('getUpdates', { offset, timeout: cfg.pollTimeoutSeconds, allowed_updates: ['message'] }, (cfg.pollTimeoutSeconds + 10) * 1000);
        beat();
        for (const u of updates) {
          offset = u.update_id + 1;
          while (busy >= cfg.inFlight) await new Promise((ok) => setTimeout(ok, 200));
          busy++;
          const started = Date.now();
          handleUpdate(u, deps)
            .then((asked) => asked !== 'ignore' && log('answered', { asked, ms: Date.now() - started }))
            .catch((err: Error) => log('answer failed', { error: err.message }))
            .finally(() => busy--);
        }
      } catch (err) {
        log('getUpdates failed', { error: (err as Error).message.replace(token, '<token>') });
        await new Promise((ok) => setTimeout(ok, 5000));
      }
    }
  };
  void run();
  log('bot polling', { username: cfg.username });
}
