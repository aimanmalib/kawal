// deploy/attest-daily.sh (cron KAWAL-ATTEST) with fake tools: the stop switch and a low attester balance stop it
// before anything is sent, a finished day is not run again, and the dry run never starts the attestation.
import { execFile } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Each test starts several shells and tools, which is slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const script = resolve(dirname(fileURLToPath(import.meta.url)), '../../../deploy/attest-daily.sh');
const dir = mkdtempSync(join(tmpdir(), 'kawal-attest-daily-'));
const bin = join(dir, 'bin');
const keys = join(dir, 'keys');
const notified = join(dir, 'notified.log');
const runs = join(dir, 'runs.log');
const refused = join(dir, 'refused.log');
const stop = join(dir, 'stop');
/** What the fake attestation prints when it fails. */
const said = join(dir, 'said');
/** The texts are the operator's to change, so the tests read them from the config. */
const hints = (JSON.parse(readFileSync(resolve(dirname(script), '../config/limits.json'), 'utf8')) as {
  attest: { failHints?: Record<string, string> };
}).attest.failHints ?? {};
let home = '';
let server: Server;
let site = '';

function exe(path: string, body: string) {
  writeFileSync(path, '#!/bin/sh\n' + body + '\n');
  chmodSync(path, 0o755);
}

beforeAll(async () => {
  mkdirSync(bin);
  mkdirSync(keys);
  writeFileSync(join(keys, 'attester'), 'not-a-real-key\n');
  for (const t of ['forge', 'cast']) exe(join(bin, t), 'exit 0');
  exe(join(dir, 'notify.sh'), `printf '%s|%s\\n' "$2" "$1" >> '${notified}'`);
  // Stands in for scripts/attest-tokens.sh: records how it was called; exits with the code in ./rc (0 by default).
  exe(join(dir, 'attest.sh'), `echo "$KAWAL_WORK_DIR $KAWAL_STOP_FILE $KAWAL_EVIDENCE_FILE $KAWAL_KEYS_DIR" >> '${runs}'; [ "$(cat '${dir}/rc' 2>/dev/null)" = 1 ] && cat '${said}' || echo 'attest-tokens: PASS, 3 tokens in 2 batches'; exit $(cat '${dir}/rc' 2>/dev/null || echo 0)`);
  writeFileSync(join(dir, 'keluar.py'), `import sys\nopen('${refused}', 'a').write(' '.join(sys.argv[1:]) + '\\n')\n`);
  server = createServer((_req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{"tokens":[]}'));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  site = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  home = mkdtempSync(join(dir, 'home-'));
  for (const f of [notified, runs, refused, stop, join(dir, 'rc')]) rmSync(f, { force: true });
  writeFileSync(said, 'attest-tokens: FAIL (no report)\n');
});

function run(env: Record<string, string> = {}, args: string[] = []): Promise<number> {
  const base: Record<string, string> = {
    PATH: '/usr/bin:/bin',
    HOME: dir,
    ATTEST_ENV: join(dir, 'none.env'),
    KAWAL_TOOLS_PATH: bin,
    KAWAL_ATTEST_HOME: home,
    KAWAL_KEYS_DIR: keys,
    PERANAN_HENTI: stop,
    PERANAN_KELUAR_PY: join(dir, 'keluar.py'),
    ATTEST_NOTIFY: join(dir, 'notify.sh'),
    ATTEST_SITE: site,
    ATTEST_DAY: '2026-11-25',
    ATTEST_BALANCE: '2.9',
    ATTEST_RUN: 'sh ' + join(dir, 'attest.sh'),
  };
  return new Promise((done) => {
    execFile('bash', [script, ...args], { env: { ...base, ...env } }, (err) => done(err ? ((err as { code?: number }).code ?? 1) : 0));
  });
}
const lines = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean) : []);

describe('deploy/attest-daily.sh', () => {
  it('attests once per UTC day in a folder of its own, with the stop switch passed on', async () => {
    expect(await run()).toBe(0);
    expect(await run()).toBe(0);
    const work = join(home, '2026-11-25');
    expect(lines(runs)).toEqual([`${work} ${stop} ${work}/attestations.md ${keys}`]);
    expect(existsSync(join(work, 'done'))).toBe(true);
    expect(await run({ ATTEST_DAY: '2026-11-26' })).toBe(0);
    expect(lines(runs)).toHaveLength(2);
    expect(lines(notified)).toEqual([]);
  });

  it('sends nothing while the stop-switch file exists, and logs the refusal', async () => {
    writeFileSync(stop, '');
    expect(await run()).toBe(5);
    expect(lines(runs)).toEqual([]);
    expect(lines(refused)).toEqual(['tolak kawal-attest']);
  });

  it('passes on a stop that the attestation itself met (exit 5) and does not mark the day done', async () => {
    writeFileSync(join(dir, 'rc'), '5');
    expect(await run()).toBe(5);
    expect(lines(refused)).toEqual(['tolak kawal-attest']);
    expect(existsSync(join(home, '2026-11-25', 'done'))).toBe(false);
  });

  it('refuses to start without a stop-switch file name', async () => {
    expect(await run({ PERANAN_HENTI: '' })).toBe(1);
    expect(lines(runs)).toEqual([]);
  });

  it('stops below the minimum balance with one funding reminder a day that starts with the clock and names the reason', async () => {
    const low = { ATTEST_BALANCE: '0.4', ATTEST_LOW_MSG: '⏰ Kawal: stopped for lack of funds — balance {balance} QIE (< {min}); send {topup} QIE to {address}' };
    expect(await run(low)).toBe(4);
    expect(await run(low)).toBe(4);
    expect(lines(runs)).toEqual([]);
    const sent = lines(notified);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/^warn\|⏰ Kawal: stopped for lack of funds — balance 0\.4 QIE \(< 0\.5\); send 1 QIE to 0x[0-9a-fA-F]{40}$/);
  });

  it('warns once a day when the attestation fails', async () => {
    writeFileSync(join(dir, 'rc'), '1');
    expect(await run()).toBe(1);
    expect(await run()).toBe(1);
    expect(lines(runs)).toHaveLength(2);
    expect(lines(notified)).toHaveLength(1);
    expect(lines(notified)[0]).toMatch(/^warn\|Kawal daily attestation failed: attest-tokens: FAIL \(no report\)/);
  });

  describe('says what to do about a failure', () => {
    const poolDown = `attest-tokens: FAIL (no report for 0x${'ab'.repeat(20)} (HTTP 503 pool_unavailable))`;
    async function warning(text: string, env: Record<string, string> = {}) {
      writeFileSync(join(dir, 'rc'), '1');
      writeFileSync(said, text + '\n');
      expect(await run(env)).toBe(1);
      expect(lines(notified)).toHaveLength(1);
      return lines(notified)[0];
    }

    it('with the hint for the error code of the API', async () => {
      expect(hints.pool_unavailable).toBeTruthy();
      expect(await warning(poolDown)).toBe(
        `warn|Kawal daily attestation failed: ${poolDown}. What to do: ${hints.pool_unavailable} Log: ${home}/attest.log.`,
      );
    });

    it('with the host text for that code when there is one, taken literally', async () => {
      const env = { ATTEST_HINT_POOL_UNAVAILABLE: 'Host text & more.', ATTEST_FAIL_MSG: 'Failed ({reason}). Do: {hint}' };
      expect(await warning(poolDown, env)).toBe(`warn|Failed (${poolDown}). Do: Host text & more.`);
    });

    it('with the default hint for an unknown code or none', async () => {
      expect(hints._default).toBeTruthy();
      expect(await warning(poolDown.replace('pool_unavailable', 'something_new'))).toContain(`What to do: ${hints._default} Log:`);
      rmSync(notified);
      expect(await warning('attest-tokens: FAIL (forge build)', { ATTEST_DAY: '2026-11-26', ATTEST_HINT__DEFAULT: 'Host default.' })).toContain('What to do: Host default. Log:');
    });

    it('with the cause of this run, not one left in the log by an earlier run', async () => {
      await warning(poolDown);
      rmSync(notified);
      const text = await warning('RPC is not chain 1990', { ATTEST_DAY: '2026-11-26' });
      expect(hints.chain_mismatch).toBeTruthy();
      expect(text).toContain(`failed: RPC is not chain 1990. What to do: ${hints.chain_mismatch} Log:`);
    });
  });

  it('the dry run checks everything and sends nothing', async () => {
    expect(await run({}, ['--dry-run'])).toBe(0);
    expect(lines(runs)).toEqual([]);
    expect(readFileSync(join(home, 'attest.log'), 'utf8')).toMatch(/dry run: balance 2\.9 QIE/);
  });
});
