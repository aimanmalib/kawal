// The `kawal` command: argument parsing, the requests it makes and what it prints, with a fake fetch in place of the
// API (the answers below are invented for the test in the API's shape, not chain data).
import { describe, expect, it } from 'vitest';
import en from '../src/i18n/en.json' with { type: 'json' };
import ms from '../src/i18n/ms.json' with { type: 'json' };
import { DEFAULT_BASE_URL } from '../src/client.js';
import { CLI_TIMEOUT_MS, parseArgs, run, UsageError } from '../src/cli.js';
import { FROM, preview, SPENDER, TOKEN } from './fixtures.js';

const ADDR = '0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5';

function report(over: Record<string, unknown> = {}) {
  return {
    token: ADDR.toLowerCase(),
    verdict: 2,
    verdictLabel: 'Check before buying',
    block: 4_242_424,
    reportHash: '0x' + '0'.repeat(64),
    facts: { symbol: 'QUSDC', name: 'QIE USD Coin' },
    trip: { buy: { ok: true, taxBps: 0 }, transfer: { ok: true, taxBps: 125 }, sell: null, sellable: true },
    reasons: [{ code: 'unverified', text: 'The token source code is not verified on the QIE explorer.' }],
    ...over,
  };
}

/** Runs the command against a fake API; returns what it printed, its exit code and the requests it made. */
async function cli(argv: string[], answer: { status?: number; body: unknown } = { body: report() }) {
  const asked: { url: string; method: string; body: unknown }[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const fetch = (async (input: URL | RequestInfo, init?: RequestInit) => {
    asked.push({ url: String(input), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200, headers: { 'content-type': 'application/json' } });
  }) as typeof globalThis.fetch;
  const code = await run(argv, { out: (s) => out.push(s), err: (s) => err.push(s), fetch });
  return { code, out: out.join('\n'), err: err.join('\n'), asked };
}

describe('parseArgs', () => {
  it('reads check and preview with their options, in either --name value or --name=value form', () => {
    expect(parseArgs(['check', ADDR])).toEqual({ command: { cmd: 'check', token: ADDR }, lang: 'en', baseUrl: DEFAULT_BASE_URL });
    expect(parseArgs(['--lang', 'ms', 'check', ADDR, '--base-url=http://127.0.0.1:8080'])).toEqual({
      command: { cmd: 'check', token: ADDR },
      lang: 'ms',
      baseUrl: 'http://127.0.0.1:8080',
    });
    expect(parseArgs(['preview', '--from', FROM, '--to', TOKEN, '--data', '0x095ea7b3', '--value=0x10']).command).toEqual({
      cmd: 'preview',
      from: FROM,
      to: TOKEN,
      data: '0x095ea7b3',
      value: '0x10',
    });
    expect(parseArgs(['preview', '--to', TOKEN, '--from', FROM]).command).toEqual({ cmd: 'preview', from: FROM, to: TOKEN });
  });

  it('answers help with no command, help, -h or --help', () => {
    for (const argv of [[], ['help'], ['check', '-h'], ['--help'], ['preview', '--from', FROM, '-h']]) expect(parseArgs(argv).command).toEqual({ cmd: 'help' });
  });

  it('refuses a wrong command line with the message that says why', () => {
    const why = (argv: string[]) => {
      try {
        parseArgs(argv);
      } catch (e) {
        return e instanceof UsageError ? [e.key, e.params] : e;
      }
      return 'accepted';
    };
    expect(why(['sell', ADDR])).toEqual(['cli.unknownCommand', { command: 'sell' }]);
    expect(why(['check'])).toEqual(['cli.missingToken', {}]);
    expect(why(['check', '0x1234'])).toEqual(['cli.notAddress', { value: '0x1234' }]);
    expect(why(['check', ADDR, ADDR])).toEqual(['cli.extra', { value: ADDR }]);
    expect(why(['check', ADDR, '--from', FROM])).toEqual(['cli.notFor', { option: '--from', command: 'check' }]);
    expect(why(['check', ADDR, '--fresh', '1'])).toEqual(['cli.unknownOption', { option: '--fresh' }]);
    expect(why(['check', ADDR, '--lang'])).toEqual(['cli.missingValue', { option: '--lang' }]);
    expect(why(['preview', '--to', TOKEN])).toEqual(['cli.missingOption', { option: '--from' }]);
    expect(why(['preview', '--from', FROM, '--to', 'bob.qie'])).toEqual(['cli.notAddress', { value: 'bob.qie' }]);
    expect(why(['preview', '--from', FROM, '--to', TOKEN, '--data', '0x123'])).toEqual(['cli.notHex', {}]);
    expect(why(['preview', '--from', FROM, '--to', TOKEN, '--value', '1.5'])).toEqual(['cli.notWei', {}]);
    expect(why(['check', ADDR, '--base-url', 'ftp://example.com'])).toEqual(['cli.notUrl', {}]);
  });
});

describe('kawal check', () => {
  it('prints the token, verdict, reasons, measured tax and the report link, asking GET /v1/token once', async () => {
    const { code, out, err, asked } = await cli(['check', ADDR]);
    expect(code).toBe(0);
    expect(err).toBe('');
    expect(asked).toEqual([{ url: `${DEFAULT_BASE_URL}/v1/token/${ADDR}?lang=en`, method: 'GET', body: null }]);
    expect(out).toBe(
      [
        'Token QUSDC (QIE USD Coin)',
        ADDR.toLowerCase(),
        '',
        'Verdict: Check before buying',
        '  - The token source code is not verified on the QIE explorer.',
        'Measured tax: buy 0.00%, transfer 1.25%, sell not measured',
        'Measured at block 4242424.',
        '',
        `Report: ${DEFAULT_BASE_URL}/token/${ADDR}`,
      ].join('\n'),
    );
  });

  it('words its own lines in Malay for --lang ms, asks the API in Malay and uses --base-url for the link', async () => {
    const { out, asked } = await cli(['check', ADDR, '--lang', 'ms', '--base-url', 'https://kawal.example/'], { body: report({ attestation: { block: 4_242_500 } }) });
    expect(asked[0]!.url).toBe(`https://kawal.example/v1/token/${ADDR}?lang=ms`);
    expect(out).toContain(ms['cli.taxes'].replace('{buy}', '0.00%').replace('{transfer}', '1.25%').replace('{sell}', ms['cli.notMeasured']));
    expect(out).toContain(ms['cli.attested'].replace('{block}', '4242500'));
    expect(out).toContain(`${ms['cli.report'].replace('{url}', '')}https://kawal.example/token/${ADDR}`);
  });

  it('names a token with no symbol and strips control characters the answer carries', async () => {
    const { out } = await cli(['check', ADDR], { body: report({ facts: { symbol: null }, verdictLabel: 'No problems\u001b[2J found‮', reasons: [], trip: null }) });
    expect(out.split('\n')[0]).toBe(`Token ${en['cli.unnamed']}`);
    expect(out).toContain('Verdict: No problems[2J found\n');
    for (const gone of ['\u001b', '‮', 'Measured tax']) expect(out).not.toContain(gone);
  });

  it('exits 1 with the API message when Kawal refuses or does not answer, and 2 for a wrong command line', async () => {
    const refused = await cli(['check', ADDR], { status: 429, body: { error: 'rate_limited', message: 'Too many checks.' } });
    expect(refused).toMatchObject({ code: 1, out: '', err: 'Kawal could not answer: Too many checks.' });
    const wrong = await cli(['check', '0x12', '--lang', 'ms']);
    expect(wrong.code).toBe(2);
    expect(wrong.err).toBe(`${ms['cli.notAddress'].replace('{value}', '0x12')}\n${ms['cli.seeHelp']}`);
    expect(wrong.asked).toEqual([]);
    expect(CLI_TIMEOUT_MS).toBeGreaterThan(60_000);
  });
});

describe('kawal preview', () => {
  it('posts the transaction and prints what leaves, what comes in, the approvals and the warnings', async () => {
    const { code, out, asked } = await cli(['preview', '--from', FROM, '--to', TOKEN, '--data', '0x095ea7b3', '--value', '1500000000000000000'], { body: preview() });
    expect(code).toBe(0);
    expect(asked).toEqual([{ url: `${DEFAULT_BASE_URL}/v1/simulate?lang=en`, method: 'POST', body: { from: FROM, to: TOKEN, data: '0x095ea7b3', value: '0x14d1120d7b160000' } }]);
    expect(out).toBe(
      [
        'Preview at block 100: this transaction should succeed.',
        '',
        en['cli.out'],
        '  −1.5 QIE',
        '',
        en['cli.in'],
        '  +2.5 TKN',
        '',
        en['cli.approvals'],
        `  Unlimited approval of 0x0000…00b2 to ${SPENDER.slice(0, 6)}…${SPENDER.slice(-4)}`,
        '',
        'Warnings',
        '  Danger: Unlimited approval',
        '    Spender can take every token.',
      ].join('\n'),
    );
  });

  it('says so when nothing changes for the sender, and when the preview is limited', async () => {
    const { out } = await cli(['preview', '--from', FROM, '--to', TOKEN, '--lang=ms'], { body: preview({ mode: 'limited', native: [], tokens: [], approvals: [], warnings: [] }) });
    expect(out.split('\n')).toEqual(['Pratonton pada blok 100: transaksi ini sepatutnya berjaya.', ms.limited, '', ms.noChanges]);
  });
});

describe('kawal help', () => {
  it('prints the usage with the default API, in Malay for --lang ms', async () => {
    const help = await cli(['help']);
    expect(help.code).toBe(0);
    expect(help.out).toBe(en['cli.help'].replace('{base}', DEFAULT_BASE_URL));
    expect(help.out).toMatch(/kawal check <token address>/);
    expect(help.asked).toEqual([]);
    expect((await cli(['--lang', 'ms'])).out).toBe(ms['cli.help'].replace('{base}', DEFAULT_BASE_URL));
  });
});
