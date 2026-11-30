// The `kawal` command (decision 0070): check a token or preview a transaction from a terminal, through the Kawal API.
// `npx https://kawal.sasateguh.com/sdk/kawal-sdk-0.1.0.tgz check 0x…` runs it with nothing installed first. It only
// reads: it asks for no key and never signs or sends a transaction. Its own text is the SDK's English and Malay
// messages; verdicts, reasons and warnings come from the API, worded in the same language. Pure apart from the
// injected fetch and output, so the parsing and the output are tested directly; bin.ts runs it.
import { createKawal, DEFAULT_BASE_URL, KawalError } from './client.js';
import { translator, type MessageKey } from './i18n/index.js';
import { summarize, type SummaryLine } from './summary.js';
import type { Preview, TokenReport } from './types.js';

type T = ReturnType<typeof translator>;

export type Command = { cmd: 'help' } | { cmd: 'check'; token: string } | { cmd: 'preview'; from: string; to: string; data?: string; value?: string };

export interface Parsed {
  command: Command;
  lang: string;
  baseUrl: string;
}

export interface CliIo {
  out: (text: string) => void;
  err: (text: string) => void;
  /** Custom fetch (tests); the global fetch otherwise. */
  fetch?: typeof fetch;
}

/** A command line that cannot run; `key` names its message. */
export class UsageError extends Error {
  constructor(
    readonly key: MessageKey,
    readonly params: Record<string, string> = {},
  ) {
    super(key);
    this.name = 'UsageError';
  }
}

// A token check that starts a new fork run can take most of a minute when the service is busy; the Telegram bot waits
// as long (config/telegram.json requestTimeoutMs).
export const CLI_TIMEOUT_MS = 90_000;

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const HEX = /^0x(?:[0-9a-fA-F]{2})*$/;
const WEI = /^(?:[0-9]+|0x[0-9a-fA-F]+)$/;
/** Options each command reads (help reads any, so -h can be added to a command line that is being written). */
const OPTIONS = {
  check: ['lang', 'base-url'],
  preview: ['lang', 'base-url', 'from', 'to', 'data', 'value'],
};

export function parseArgs(argv: readonly string[]): Parsed {
  const opts = new Map<string, string>();
  const words: string[] = [];
  let help = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '-h' || arg === '--help') help = true;
    else if (!arg.startsWith('--')) words.push(arg);
    else {
      const eq = arg.indexOf('=');
      const name = arg.slice(2, eq === -1 ? undefined : eq);
      if (!OPTIONS.preview.includes(name)) throw new UsageError('cli.unknownOption', { option: `--${name}` });
      const value = eq === -1 ? argv[++i] : arg.slice(eq + 1);
      if (!value || (eq === -1 && value.startsWith('--'))) throw new UsageError('cli.missingValue', { option: `--${name}` });
      opts.set(name, value);
    }
  }
  const lang = opts.get('lang') ?? 'en';
  const baseUrl = opts.get('base-url') ?? DEFAULT_BASE_URL;
  if (!isHttpUrl(baseUrl)) throw new UsageError('cli.notUrl');
  const [name = 'help', ...rest] = words;
  const cmd = help ? 'help' : name;
  if (cmd === 'help') return { command: { cmd }, lang, baseUrl };
  if (cmd !== 'check' && cmd !== 'preview') throw new UsageError('cli.unknownCommand', { command: cmd });
  for (const o of opts.keys()) if (!OPTIONS[cmd].includes(o)) throw new UsageError('cli.notFor', { option: `--${o}`, command: cmd });
  if (cmd === 'check') {
    const [token, extra] = rest;
    if (token === undefined) throw new UsageError('cli.missingToken');
    if (extra !== undefined) throw new UsageError('cli.extra', { value: extra });
    if (!ADDRESS.test(token)) throw new UsageError('cli.notAddress', { value: token });
    return { command: { cmd, token }, lang, baseUrl };
  }
  if (rest[0] !== undefined) throw new UsageError('cli.extra', { value: rest[0] });
  const address = (option: 'from' | 'to') => {
    const v = opts.get(option);
    if (v === undefined) throw new UsageError('cli.missingOption', { option: `--${option}` });
    if (!ADDRESS.test(v)) throw new UsageError('cli.notAddress', { value: v });
    return v;
  };
  const from = address('from');
  const to = address('to');
  const data = opts.get('data');
  const value = opts.get('value');
  if (data !== undefined && !HEX.test(data)) throw new UsageError('cli.notHex');
  if (value !== undefined && !WEI.test(value)) throw new UsageError('cli.notWei');
  return { command: { cmd, from, to, ...(data === undefined ? {} : { data }), ...(value === undefined ? {} : { value }) }, lang, baseUrl };
}

function isHttpUrl(text: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(text).protocol);
  } catch {
    return false;
  }
}

/** Text from the API (or a token's own name) without control or text-direction characters, so it cannot steer the terminal. */
const plain = (text: string) => text.replace(/[\p{Cc}‪-‮⁦-⁩]/gu, '');
const percent = (bps: number | null | undefined, none: string) => (typeof bps === 'number' ? `${(bps / 100).toFixed(2)}%` : none);

/** `kawal check`: the token, the verdict and its reasons, the measured tax and the link to the full report. */
export function formatToken(r: TokenReport, t: T, reportUrl: string): string {
  const sym = r.facts?.symbol;
  const name = r.facts?.name;
  const symbol = sym ? `${sym}${name && name !== sym ? ` (${name})` : ''}` : t('cli.unnamed');
  const lines = [t('cli.token', { symbol }), r.token, '', t('cli.verdict', { verdict: r.verdictLabel ?? String(r.verdict) })];
  for (const reason of r.reasons ?? []) if (reason.text) lines.push(`  - ${reason.text}`);
  const trip = r.trip;
  if (trip && (trip.buy || trip.transfer || trip.sell)) {
    const none = t('cli.notMeasured');
    lines.push(t('cli.taxes', { buy: percent(trip.buy?.taxBps, none), transfer: percent(trip.transfer?.taxBps, none), sell: percent(trip.sell?.taxBps, none) }));
  }
  lines.push(t('cli.block', { block: r.block }));
  if (typeof r.attestation?.block === 'number') lines.push(t('cli.attested', { block: r.attestation.block }));
  return [...lines.map(plain), '', t('cli.report', { url: reportUrl })].join('\n');
}

/** `kawal preview`: the headline, what leaves the wallet, what comes in, approvals and the warnings. */
export function formatPreview(p: Preview, t: T): string {
  const s = summarize(p, t);
  const lines = [s.headline];
  if (s.limited) lines.push(t('limited'));
  const group = (title: string, rows: SummaryLine[]) => {
    if (rows.length) lines.push('', title, ...rows.map((r) => `  ${r.text}`));
  };
  group(t('cli.out'), s.changes.filter((c) => c.amount && c.tone === 'out'));
  group(t('cli.in'), s.changes.filter((c) => c.amount && c.tone === 'in'));
  group(t('cli.approvals'), s.changes.filter((c) => !c.amount));
  if (!s.changes.length) lines.push('', t('noChanges'));
  if (s.warnings.length) lines.push('', t('warnings'), ...s.warnings.flatMap((w) => [`  ${w.label}: ${w.title}`, `    ${w.detail}`]));
  return lines.map(plain).join('\n');
}

/** Runs one command line; the answer is the exit code: 0 done, 1 Kawal could not answer, 2 the command line is wrong. */
export async function run(argv: readonly string[], io: CliIo): Promise<number> {
  let parsed: Parsed;
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    // Word the mistake in the language asked for, when --lang got that far.
    const at = argv.indexOf('--lang');
    const t = translator(argv.find((a) => a.startsWith('--lang='))?.slice(7) ?? (at === -1 ? undefined : argv[at + 1]));
    io.err(`${t(err.key, err.params)}\n${t('cli.seeHelp')}`);
    return 2;
  }
  const { command, lang, baseUrl } = parsed;
  const t = translator(lang);
  if (command.cmd === 'help') {
    io.out(t('cli.help', { base: DEFAULT_BASE_URL }));
    return 0;
  }
  const kawal = createKawal({ baseUrl, lang, timeoutMs: CLI_TIMEOUT_MS, ...(io.fetch ? { fetch: io.fetch } : {}) });
  try {
    if (command.cmd === 'check') {
      io.out(formatToken(await kawal.checkToken(command.token), t, `${kawal.baseUrl}/token/${command.token}`));
    } else {
      const { from, to, data, value } = command;
      io.out(formatPreview(await kawal.simulate({ from, to, ...(data === undefined ? {} : { data }), ...(value === undefined ? {} : { value }) }), t));
    }
    return 0;
  } catch (err) {
    if (!(err instanceof KawalError)) throw err;
    io.err(t('cli.failed', { message: plain(err.message) }));
    return 1;
  }
}
