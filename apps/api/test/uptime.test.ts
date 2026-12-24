// deploy/uptime.sh against a local server: two failures in a row warn once, recovery sends one info line.
// The preview fork pool in the /healthz body is judged the same way, apart from the site itself.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer, type Server } from 'node:http';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';

const script = resolve(dirname(fileURLToPath(import.meta.url)), '../../../deploy/uptime.sh');
const dir = mkdtempSync(join(tmpdir(), 'kawal-uptime-'));
const log = join(dir, 'notify.log');
const notify = join(dir, 'notify.sh');
let status = 200;
let server: Server;
let url = '';

beforeAll(async () => {
  writeFileSync(notify, `#!/bin/sh\nprintf '%s|%s\\n' "$2" "$1" >> '${log}'\n`);
  chmodSync(notify, 0o755);
  server = createServer((_req, res) => res.writeHead(status).end('x'));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const addr = server.address() as { port: number };
  url = `http://127.0.0.1:${addr.port}`;
});
afterAll(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

// Async: the local server below runs in this same process and must keep answering.
const run = (now: number, overrides: NodeJS.ProcessEnv = {}) =>
  promisify(execFile)('bash', [script], {
    env: {
      PATH: process.env.PATH,
      UPTIME_URL: url,
      UPTIME_STATE: join(dir, 'state'),
      UPTIME_LOG: join(dir, 'checks.log'),
      UPTIME_NOTIFY: notify,
      UPTIME_NOW: String(now),
      UPTIME_CONTAINER: 'kawal-test-missing',
      ...overrides,
    },
  });
const sent = () => {
  try {
    return readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
  } catch {
    return [];
  }
};

describe('deploy/uptime.sh', () => {
  const day = Date.UTC(2026, 10, 20, 1) / 1000;

  it('stays quiet while the site answers 200', async () => {
    await run(day);
    expect(sent()).toEqual([]);
  });

  it('warns once after two failures in a row, not after one', async () => {
    status = 502;
    await run(day + 300);
    expect(sent()).toEqual([]);
    await run(day + 600);
    await run(day + 900);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatch(/^warn\|.*\/=502 \/healthz=502/);
  });

  it('sends one info line on recovery', async () => {
    status = 200;
    await run(day + 1200);
    await run(day + 1500);
    expect(sent()).toHaveLength(2);
    expect(sent()[1]).toMatch(/^info\|/);
  });

  it('logs every check as "<epoch> <up|down>" for the uptime measurement', () => {
    const lines = readFileSync(join(dir, 'checks.log'), 'utf8').trim().split('\n');
    expect(lines).toEqual([
      `${day} up`,
      `${day + 300} down`,
      `${day + 600} down`,
      `${day + 900} down`,
      `${day + 1200} up`,
      `${day + 1500} up`,
    ]);
  });
});

describe('deploy/uptime.sh preview forks', () => {
  const day = Date.UTC(2026, 10, 22, 1) / 1000;
  const forks = (ready: number, size = 2) => JSON.stringify({ ok: true, pool: { size, ready, busy: 0, queued: 0 } });

  // A stand-in docker: the container state is not under test here, and the real client is slow on a busy machine.
  const bin = join(dir, 'bin');
  beforeAll(() => {
    mkdirSync(bin);
    writeFileSync(join(bin, 'docker'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  });

  /** One site with its own server, state and messages, so sites can be checked at the same time. */
  const site = async (oldState?: string) => {
    const home = mkdtempSync(join(dir, 'site-'));
    const state = join(home, 'state');
    const messages = join(home, 'messages');
    const notifier = join(home, 'notify.sh');
    writeFileSync(messages, '');
    writeFileSync(notifier, `#!/bin/sh\nprintf '%s|%s\\n' "$2" "$1" >> '${messages}'\n`, { mode: 0o755 });
    if (oldState !== undefined) writeFileSync(state, oldState);
    let body = '';
    const own = createServer((_req, res) => res.end(body));
    await new Promise<void>((r) => own.listen(0, '127.0.0.1', r));
    onTestFinished(() => void own.close());
    const { port } = own.address() as { port: number };
    const read = (file: string) => readFileSync(file, 'utf8').split('\n').filter(Boolean);
    return {
      state: () => read(state),
      /** Runs one check per body, five minutes apart, and returns the messages those checks sent. */
      checks: async (bodies: string[], from = day) => {
        const before = read(messages).length;
        for (const [i, next] of bodies.entries()) {
          body = next;
          await run(from + i * 300, {
            PATH: `${bin}:${process.env.PATH}`,
            UPTIME_URL: `http://127.0.0.1:${port}`,
            UPTIME_STATE: state,
            UPTIME_LOG: join(home, 'checks.log'),
            UPTIME_NOTIFY: notifier,
          });
        }
        return read(messages).slice(before);
      },
    };
  };

  it('warns once a day while no fork is ready, then sends one info line', { timeout: 60_000 }, async () => {
    const { checks } = await site();
    const warned = await checks([forks(0), forks(0), forks(0)]);
    expect(warned).toHaveLength(1);
    expect(warned[0]).toMatch(/^warn\|Kawal \(/);
    for (const part of ['0/2', 'Kenapa: ', 'Buat: ', 'docker restart kawal-test-missing']) {
      expect(warned[0]).toContain(part);
    }
    expect(await checks([forks(0), forks(0)], day + 86_400)).toEqual(warned);
    const recovered = await checks([forks(2), forks(2)], day + 90_000);
    expect(recovered).toHaveLength(1);
    expect(recovered[0]).toMatch(/^info\|Kawal \(.*2\/2/);
  });

  it('stays quiet when a fork is ready again at the next check', { timeout: 60_000 }, async () => {
    const { checks } = await site();
    expect(await checks([forks(0), forks(1), forks(0), forks(2)])).toEqual([]);
  });

  it('does not judge a body without pool numbers', { timeout: 60_000 }, async () => {
    const odd = ['not json', '', '[]', '{"ok":true,"pool":null}', '{"pool":{"size":2}}', forks(0, 0)];
    const quiet = [...odd.map((body) => [body, body]), [forks(0), 'not json', forks(0)]];
    const sentBy = await Promise.all(quiet.map(async (bodies) => (await site()).checks(bodies)));
    expect(sentBy).toEqual(quiet.map(() => []));
  });

  it('does not take a body without pool numbers for a recovery', { timeout: 60_000 }, async () => {
    const { checks } = await site();
    expect(await checks([forks(0), forks(0), 'not json'])).toHaveLength(1);
    expect(await checks([forks(2)], day + 900)).toHaveLength(1);
  });

  it('reads a state file from before the pool line and keeps its first line', { timeout: 60_000 }, async () => {
    const { checks, state } = await site('down 3\n');
    const levels = (await checks([forks(0), forks(0)])).map((m) => m.split('|')[0]);
    expect(levels).toEqual(['info', 'warn']);
    expect(state().slice(0, 2)).toEqual(['up 0', 'pool dead 2']);
  });
});
