// deploy/uptime.sh against a local server: two failures in a row warn once, recovery sends one info line.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer, type Server } from 'node:http';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
const run = (now: number) =>
  promisify(execFile)('bash', [script], {
    env: {
      PATH: process.env.PATH,
      UPTIME_URL: url,
      UPTIME_STATE: join(dir, 'state'),
      UPTIME_LOG: join(dir, 'checks.log'),
      UPTIME_NOTIFY: notify,
      UPTIME_NOW: String(now),
      UPTIME_CONTAINER: 'kawal-test-missing',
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
