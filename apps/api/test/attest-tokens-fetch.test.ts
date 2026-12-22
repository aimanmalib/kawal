// scripts/attest-tokens.sh, the report fetch: a report that does not arrive is asked for again, and the FAIL line names
// the HTTP status and the API's error code. Fake `cast` and `forge`: every report is already attested on the fake chain,
// so the run ends before anything could be sent, and there is no key file at all.
import { execFile } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Each test starts several shells and tools, which is slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const config = <T>(name: string) => JSON.parse(readFileSync(join(root, 'config', name), 'utf8')) as T;
const { chainId } = config<{ chainId: number }>('mainnet.json');
const tries = config<{ attest: { reportTries?: number } }>('limits.json').attest.reportTries ?? 0;

const dir = mkdtempSync(join(tmpdir(), 'kawal-attest-fetch-'));
const bin = join(dir, 'bin');
const forged = join(dir, 'forge.log');
// Sorts before every other address, so it is the first report asked for.
const token = '0x' + '0'.repeat(39) + '1';
const poolDown = (res: ServerResponse) =>
  res.writeHead(503, { 'content-type': 'application/json' }).end('{"error":"pool_unavailable","message":"The preview engine is starting"}');
let server: Server;
let site = '';
let work = '';
let asked = 0;
/** Answers request number n (from 1) for the report of `token`; true = the report is sent. */
let answer: (n: number, res: ServerResponse) => boolean = () => true;

function exe(name: string, body: string) {
  writeFileSync(join(bin, name), '#!/bin/sh\n' + body + '\n');
  chmodSync(join(bin, name), 0o755);
}

beforeAll(async () => {
  mkdirSync(bin);
  mkdirSync(join(dir, 'keys'));
  exe('cast', `case "$1" in chain-id) echo ${chainId} ;; call) echo '(2, 999999999, 1, 0x00)' ;; *) exit 1 ;; esac`);
  exe('forge', `echo "$1" >> '${forged}'; [ "$1" = build ]`);
  server = createServer((req, res) => {
    const json = (body: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (req.url === '/v1/tokens') return json({ tokens: [{ token }] });
    const address = (req.url ?? '').split('/').pop();
    if (address === token && !answer(++asked, res)) return;
    json({ token: address, block: 1, verdict: 1 });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  site = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  work = mkdtempSync(join(dir, 'work-'));
  asked = 0;
  rmSync(forged, { force: true });
});

function run(): Promise<{ code: number; out: string; err: string }> {
  const env = {
    PATH: `${bin}:/usr/bin:/bin`,
    HOME: dir,
    QIE_RPC_URL: 'http://127.0.0.1:1',
    KAWAL_KEYS_DIR: join(dir, 'keys'),
    KAWAL_WORK_DIR: work,
    KAWAL_EVIDENCE_FILE: join(work, 'attestations.md'),
    KAWAL_REPORT_RETRY_SECONDS: '0',
  };
  return new Promise((done) => {
    execFile('bash', [join(root, 'scripts/attest-tokens.sh'), '--mainnet', site], { env }, (error, out, err) =>
      done({ code: error ? Number(error.code ?? 1) : 0, out, err }));
  });
}

describe('scripts/attest-tokens.sh report fetch', () => {
  it('asks again while the preview forks start and takes the report that then arrives', async () => {
    answer = (n, res) => n >= tries || !poolDown(res);
    const r = await run();
    expect(r.err).toContain(`no report for ${token} (HTTP 503 pool_unavailable), try 1 of ${tries}`);
    expect(r.out).toContain('attest-tokens: PASS, nothing new to attest');
    expect(r.code).toBe(0);
    expect(asked).toBe(tries);
    expect(existsSync(join(work, 'unchanged', `${token}.json`))).toBe(true);
    expect(readFileSync(forged, 'utf8').trim()).toBe('build');
  });

  it('gives up after attest.reportTries with the HTTP status and the error code', async () => {
    answer = (_n, res) => !poolDown(res);
    const r = await run();
    expect(r.code).toBe(1);
    expect(r.err).toContain(`attest-tokens: FAIL (no report for ${token} (HTTP 503 pool_unavailable))`);
    expect(asked).toBe(tries);
    expect(readdirSync(join(work, 'reports'))).toEqual([]);
    expect(existsSync(forged)).toBe(false);
  });

  it('names the status alone when the answer carries no error code, and says when there was no answer', async () => {
    answer = (_n, res) => !res.writeHead(502).end('<html>Bad gateway</html>');
    expect((await run()).err).toContain(`FAIL (no report for ${token} (HTTP 502))`);
    answer = (_n, res) => !res.destroy();
    expect((await run()).err).toContain(`FAIL (no report for ${token} (HTTP 000 unreachable))`);
  });
});
