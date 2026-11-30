// Kawal's Telegram bot (decision 0067): what a message asks for, the per-chat limit, the reply built from the API's
// token report in the reader's language, and that a failed lookup still answers with the report link.
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createI18n } from '../src/i18n.js';
import { ChatLimiter, formatReport, handleUpdate, loadBotConfig, parseMessage, type BotDeps, type Lookup, type Report } from '../src/bot/telegram.js';

const config = loadConfig();
const i18n = createI18n(config.i18n);
const cfg = loadBotConfig(new URL('../../../config', import.meta.url).pathname);
const QUSDC = '0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5';

const red: Report = {
  token: '0x112211d4f62a11a62674cb7dc4173c5dcc7ad12f',
  verdict: 3,
  verdictLabel: 'Selling looks blocked or heavily taxed',
  reasons: [{ text: 'The buy failed in the check, so selling could not be tried: Qiedex: TRANSFER_FAILED' }, { text: 'One address holds 90.00% of the supply.' }],
  trip: { buy: { ok: false, taxBps: null }, transfer: null, sell: null },
  facts: { symbol: 'KTRAP', name: 'Kawal Fixture Trap (test, do not buy)' },
  attestation: { block: 12270497 },
};

function deps(lookup: (address: string, locale: string) => Promise<Lookup>, now = () => 0) {
  const sent: { chat: number; text: string }[] = [];
  const d: BotDeps = {
    cfg,
    pick: (code) => i18n.pick(code ?? null, null),
    translator: (locale) => i18n.translator(locale),
    limiter: new ChatLimiter(cfg.perChatPerMinute, now),
    lookup,
    send: async (chat, text) => void sent.push({ chat, text }),
    typing: async () => undefined,
  };
  return { d, sent };
}

const msg = (text: string, type = 'private', language_code = 'en') => ({ update_id: 1, message: { chat: { id: 42, type }, text, from: { language_code } } });

describe('parseMessage', () => {
  it('reads an address alone, /check with an address, /start and /help', () => {
    expect(parseMessage(QUSDC, 'KawalQIEBot', true)).toEqual({ kind: 'check', address: QUSDC });
    expect(parseMessage(`/check ${QUSDC}`, 'KawalQIEBot', true)).toEqual({ kind: 'check', address: QUSDC });
    expect(parseMessage(`/check@KawalQIEBot ${QUSDC}`, 'KawalQIEBot', false)).toEqual({ kind: 'check', address: QUSDC });
    expect(parseMessage('/start', 'KawalQIEBot', true)).toEqual({ kind: 'start' });
    expect(parseMessage('/help', 'KawalQIEBot', true)).toEqual({ kind: 'help' });
  });

  it('refuses a short or long hex string, and stays quiet in groups unless asked by command', () => {
    expect(parseMessage('0x1234', 'KawalQIEBot', true)).toEqual({ kind: 'notAddress' });
    expect(parseMessage('0x' + 'a'.repeat(41), 'KawalQIEBot', true)).toEqual({ kind: 'notAddress' });
    expect(parseMessage(QUSDC, 'KawalQIEBot', false)).toEqual({ kind: 'ignore' });
    expect(parseMessage(`/check@OtherBot ${QUSDC}`, 'KawalQIEBot', false)).toEqual({ kind: 'ignore' });
    expect(parseMessage('', 'KawalQIEBot', true)).toEqual({ kind: 'ignore' });
  });
});

describe('ChatLimiter', () => {
  it('allows the configured number per chat per minute, then again after a minute', () => {
    let t = 0;
    const limiter = new ChatLimiter(2, () => t);
    expect([limiter.allow(1), limiter.allow(1), limiter.allow(1), limiter.allow(2)]).toEqual([true, true, false, true]);
    t = 60_000;
    expect(limiter.allow(1)).toBe(true);
  });
});

describe('formatReport', () => {
  it('names the token, gives the verdict and reasons, the measured tax, the attestation and the report link', () => {
    const text = formatReport(red, i18n.translator('en'), cfg);
    expect(text).toContain('Token KTRAP (Kawal Fixture Trap (test, do not buy))');
    expect(text).toContain('⛔ Selling looks blocked or heavily taxed');
    expect(text).toContain('• The buy failed in the check');
    expect(text).toContain('Measured tax: buy not measured, transfer not measured, sell not measured');
    expect(text).toContain('from block 12270497');
    expect(text).toContain(`Full report: ${cfg.siteBase}/token/${red.token}`);
  });

  it('writes in Malay when asked', () => {
    const text = formatReport({ ...red, verdict: 1, reasons: [], trip: { buy: { taxBps: 0 }, transfer: { taxBps: 0 }, sell: { taxBps: 100 } } }, i18n.translator('ms'), cfg);
    expect(text).toContain('✅');
    expect(text).toContain('Cukai diukur: beli 0.00%, pindah 0.00%, jual 1.00%');
    expect(text).toContain('Laporan penuh:');
  });
});

describe('handleUpdate', () => {
  it('answers an address with the report in the reader language and asks the API in that language', async () => {
    const asked: string[] = [];
    const { d, sent } = deps(async (address, locale) => {
      asked.push(`${address} ${locale}`);
      return { ok: true, report: red };
    });
    expect(await handleUpdate(msg(QUSDC, 'private', 'ms-MY'), d)).toBe('check');
    expect(asked).toEqual([`${QUSDC} ms`]);
    expect(sent[0]!.text).toContain('Laporan penuh:');
  });

  it('says why the API refused, and gives the report link when the API is down', async () => {
    const refused = deps(async () => ({ ok: false, status: 400, message: 'That is not a token address.' }));
    await handleUpdate(msg(QUSDC), refused.d);
    expect(refused.sent[0]!.text).toBe('Kawal could not check that: That is not a token address.');
    const down = deps(async () => {
      throw new Error('timeout');
    });
    await handleUpdate(msg(QUSDC), down.d);
    expect(down.sent[0]!.text).toContain(`${cfg.siteBase}/token/${QUSDC}`);
  });

  it('stops a chat after the per-minute limit and never asks the API for help or a bad address', async () => {
    let lookups = 0;
    const { d, sent } = deps(async () => {
      lookups++;
      return { ok: true, report: red };
    });
    for (let i = 0; i < cfg.perChatPerMinute + 1; i++) await handleUpdate(msg(QUSDC), d);
    await handleUpdate(msg('/help'), d);
    await handleUpdate(msg('hello'), d);
    expect(lookups).toBe(cfg.perChatPerMinute);
    expect(sent.at(-3)!.text).toBe(i18n.translator('en')('bot.tooMany'));
    expect(sent.at(-1)!.text).toBe(i18n.translator('en')('bot.notAddress'));
  });

  it('greets with what Kawal does and that it never asks for keys', async () => {
    const { d, sent } = deps(async () => ({ ok: true, report: red }));
    await handleUpdate(msg('/start'), d);
    expect(sent[0]!.text).toContain(`${cfg.siteBase}/tokens`);
    expect(sent[0]!.text).toContain('never will');
  });
});
