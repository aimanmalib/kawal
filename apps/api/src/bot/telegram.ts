// Kawal's Telegram bot (decision 0067): someone sends a QIE token address, the bot asks the public Kawal API for the
// same token report the site shows and answers with the verdict, the reasons, the measured tax and a link to the full
// report. Pure logic here (parsing, the per-chat limit, the reply text); the process that talks to Telegram is
// bot-main.ts. A check stores nothing: the per-chat counter lives in memory for one minute. /watch, /unwatch and
// /watches (decision 0074, bot/watches.ts) keep what a chat's alerts need, and /unwatch deletes it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Translate } from '../i18n.js';
import { answerWatch, type WatchDeps } from './watches.js';

export const botConfigSchema = z.object({
  username: z.string().min(1),
  apiBase: z.string().url(),
  siteBase: z.string().url(),
  perChatPerMinute: z.number().int().positive(),
  pollTimeoutSeconds: z.number().int().positive().max(50),
  requestTimeoutMs: z.number().int().positive(),
  reasonsShown: z.number().int().positive(),
  inFlight: z.number().int().positive(),
  watch: z.object({
    enabled: z.boolean(),
    maxPerChat: z.number().int().positive(),
    pollSeconds: z.number().int().positive(),
    alertsPerPoll: z.number().int().positive(),
  }),
});
export type BotConfig = z.infer<typeof botConfigSchema>;

export function loadBotConfig(configDir: string): BotConfig {
  return botConfigSchema.parse(JSON.parse(readFileSync(join(configDir, 'telegram.json'), 'utf8')));
}

const ADDRESS = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/;
/** What /watch and /unwatch take: a 0x address or a name such as alice.qie (the API resolves and checks the name). */
const TARGET = /^(?:0x[0-9a-f]{40}|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z]{2,16})$/;

export type Asked =
  | { kind: 'start' }
  | { kind: 'help' }
  | { kind: 'check'; address: string }
  | { kind: 'notAddress' }
  | { kind: 'watch'; target: string }
  | { kind: 'unwatch'; target: string | null }
  | { kind: 'watches' }
  | { kind: 'watchUsage' }
  | { kind: 'ignore' };

/** What a message asks for. In a group the bot answers only commands addressed to it or to every bot. */
export function parseMessage(text: string | undefined, username: string, privateChat: boolean): Asked {
  const body = (text ?? '').trim();
  if (!body) return { kind: 'ignore' };
  const command = /^\/(\w+)(?:@(\w+))?/.exec(body);
  if (command) {
    const [, name, target] = command;
    if (target && target.toLowerCase() !== username.toLowerCase()) return { kind: 'ignore' };
    if (name === 'start') return { kind: 'start' };
    if (name === 'help') return { kind: 'help' };
    if (name === 'check') {
      const found = ADDRESS.exec(body);
      return found ? { kind: 'check', address: found[0] } : { kind: 'notAddress' };
    }
    if (name === 'watch' || name === 'unwatch' || name === 'watches') {
      const words = body.slice(command[0].length).trim().toLowerCase().split(/\s+/).filter(Boolean);
      const target = words[0] ?? null;
      if (words.length > 1 || (target !== null && (name === 'watches' || !TARGET.test(target)))) return { kind: 'watchUsage' };
      if (name === 'watches') return { kind: 'watches' };
      if (name === 'unwatch') return { kind: 'unwatch', target };
      return target === null ? { kind: 'watchUsage' } : { kind: 'watch', target };
    }
    return privateChat ? { kind: 'help' } : { kind: 'ignore' };
  }
  if (!privateChat) return { kind: 'ignore' };
  const found = ADDRESS.exec(body);
  return found ? { kind: 'check', address: found[0] } : { kind: 'notAddress' };
}

/** At most `perMinute` checks per chat in any 60 s; old stamps are dropped as they age. */
export class ChatLimiter {
  private readonly seen = new Map<number, number[]>();
  constructor(
    private readonly perMinute: number,
    private readonly now: () => number = Date.now,
  ) {}

  allow(chatId: number): boolean {
    const t = this.now();
    const recent = (this.seen.get(chatId) ?? []).filter((s) => t - s < 60_000);
    if (recent.length >= this.perMinute) {
      this.seen.set(chatId, recent);
      return false;
    }
    recent.push(t);
    this.seen.set(chatId, recent);
    if (this.seen.size > 10_000) for (const [id, stamps] of this.seen) if (stamps.every((s) => t - s >= 60_000)) this.seen.delete(id);
    return true;
  }
}

interface Step {
  ok?: boolean;
  taxBps?: number | null;
}
export interface Report {
  token: string;
  verdict: 1 | 2 | 3;
  verdictLabel?: string;
  reasons?: { text?: string }[];
  trip?: { buy?: Step | null; transfer?: Step | null; sell?: Step | null } | null;
  facts?: { symbol?: string | null; name?: string | null } | null;
  attestation?: { block?: number } | null;
}

const ICON = { 1: '✅', 2: '⚠️', 3: '⛔' } as const;
const pct = (bps: number | null | undefined, none: string) => (typeof bps === 'number' ? `${(bps / 100).toFixed(2)}%` : none);

/** The reply: token, verdict in the reader's language (from the API), reasons, measured tax, attestation, link. */
export function formatReport(r: Report, t: Translate, cfg: Pick<BotConfig, 'siteBase' | 'reasonsShown'>): string {
  const lines: string[] = [];
  const { symbol: sym, name } = r.facts ?? {};
  const symbol = sym ? `${sym}${name && name !== sym ? ` (${name})` : ''}` : t('bot.unnamed');
  lines.push(t('bot.token', { symbol }), r.token);
  lines.push('', `${ICON[r.verdict] ?? ''} ${r.verdictLabel ?? ''}`.trim());
  for (const reason of (r.reasons ?? []).slice(0, cfg.reasonsShown)) if (reason.text) lines.push(`• ${reason.text}`);
  const trip = r.trip;
  if (trip && (trip.buy || trip.transfer || trip.sell)) {
    const none = t('bot.notMeasured');
    lines.push('', t('bot.taxes', { buy: pct(trip.buy?.taxBps, none), transfer: pct(trip.transfer?.taxBps, none), sell: pct(trip.sell?.taxBps, none) }));
  }
  if (typeof r.attestation?.block === 'number') lines.push(t('bot.attested', { block: r.attestation.block }));
  lines.push('', t('bot.report', { url: new URL(`/token/${r.token}`, cfg.siteBase).href }));
  return lines.join('\n');
}

export type Lookup = { ok: true; report: Report } | { ok: false; status: number; message?: string };

export interface Update {
  update_id: number;
  message?: { chat: { id: number; type: string }; text?: string; from?: { language_code?: string } };
}

export interface BotDeps {
  cfg: BotConfig;
  /** The reader's language from Telegram's language_code; English otherwise. */
  pick: (languageCode: string | undefined) => string;
  translator: (locale: string) => Translate;
  limiter: ChatLimiter;
  lookup: (address: string, locale: string) => Promise<Lookup>;
  send: (chatId: number, text: string) => Promise<void>;
  typing: (chatId: number) => Promise<void>;
  /** Kawal Watch in chats (decision 0074). Absent, or `cfg.watch.enabled` false: the watch commands say they are off. */
  watch?: WatchDeps;
}

/** /help: what the bot does and, when watches are on, the watch commands and what a watch keeps. */
export function helpText(t: Translate, watching: boolean): string {
  return watching ? [t('bot.help'), t('bot.watch.help'), t('bot.privacy')].join('\n\n') : t('bot.help');
}

/** Answers one update; returns what was asked, for the process log (no chat id, no text). */
export async function handleUpdate(u: Update, d: BotDeps): Promise<Asked['kind']> {
  const m = u.message;
  if (!m) return 'ignore';
  const asked = parseMessage(m.text, d.cfg.username, m.chat.type === 'private');
  if (asked.kind === 'ignore') return asked.kind;
  const locale = d.pick(m.from?.language_code);
  const t = d.translator(locale);
  const chat = m.chat.id;
  const watch = d.cfg.watch.enabled ? d.watch : undefined;
  if (asked.kind === 'start') await d.send(chat, t('bot.start', { site: new URL('/tokens', d.cfg.siteBase).href }) + '\n\n' + helpText(t, !!watch));
  else if (asked.kind === 'help') await d.send(chat, helpText(t, !!watch));
  else if (asked.kind === 'notAddress') await d.send(chat, t('bot.notAddress'));
  else if (asked.kind === 'watch' || asked.kind === 'unwatch' || asked.kind === 'watches' || asked.kind === 'watchUsage') {
    if (!watch) await d.send(chat, t('bot.watch.off', { url: new URL('/watch', d.cfg.siteBase).href }));
    else if (asked.kind === 'watchUsage') await d.send(chat, t('bot.watch.usage'));
    else if (asked.kind === 'watch' && !d.limiter.allow(chat)) await d.send(chat, t('bot.tooMany'));
    else await d.send(chat, await answerWatch(asked, chat, locale, t, watch));
  } else if (!d.limiter.allow(chat)) await d.send(chat, t('bot.tooMany'));
  else {
    await d.typing(chat).catch(() => undefined);
    const found = await d.lookup(asked.address, locale).catch((): Lookup => ({ ok: false, status: 0 }));
    if (found.ok) await d.send(chat, formatReport(found.report, t, d.cfg));
    else if (found.status === 400 && found.message) await d.send(chat, t('bot.refused', { message: found.message }));
    else await d.send(chat, t('bot.unavailable', { url: new URL(`/token/${asked.address}`, d.cfg.siteBase).href }));
  }
  return asked.kind;
}
