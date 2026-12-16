// Container health checks: sparse intervals with a fast start, a light check command, and a deploy that waits for all three.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

// Docker durations as written here: 2s, 90s, 5m, 1m30s.
function seconds(value: string): number {
  const parts = [...value.trim().matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h)/g)];
  expect(parts.map((p) => p[0]).join(''), `duration ${value}`).toBe(value.trim());
  const unit: Record<string, number> = { ms: 0.001, s: 1, m: 60, h: 3600 };
  return parts.reduce((sum, p) => sum + Number(p[1]) * unit[p[2] as string]!, 0);
}

type Check = { interval: number; retries: number; startPeriod: number; startInterval: number };

function expectPolicy(c: Check, minInterval: number, maxSilence: number) {
  expect(c.interval).toBeGreaterThanOrEqual(minInterval);
  expect(c.interval * c.retries).toBeLessThanOrEqual(maxSilence);
  expect(c.retries).toBeGreaterThanOrEqual(1);
  expect(c.retries).toBeLessThanOrEqual(3);
  expect(c.startPeriod).toBeGreaterThanOrEqual(30);
  expect(c.startInterval).toBeGreaterThan(0);
  expect(c.startInterval).toBeLessThanOrEqual(3);
}

describe('image health check (kawal-api)', () => {
  const line = read('Dockerfile').replace(/\\\n\s*/g, ' ').split('\n').find((l) => l.startsWith('HEALTHCHECK'));
  const opt = (name: string) => {
    const m = line?.match(new RegExp(`--${name}=(\\S+)`));
    expect(m, `--${name}`).toBeTruthy();
    return m![1]!;
  };

  it('checks every two minutes or more and every few seconds while starting', () => {
    expect(line).toBeTruthy();
    expectPolicy(
      {
        interval: seconds(opt('interval')),
        retries: Number(opt('retries')),
        startPeriod: seconds(opt('start-period')),
        startInterval: seconds(opt('start-interval')),
      },
      120,
      360,
    );
  });

  it('uses http.get, not fetch', () => {
    const cmd = line!.slice(line!.indexOf('CMD'));
    expect(cmd).toContain("require('http').get(");
    expect(cmd).not.toContain('fetch(');
  });
});

describe('compose health checks (kawal-watch, kawal-bot)', () => {
  const compose = read('deploy/compose.yaml');
  // The block of one service: from its key to the next top-level service key or section.
  const service = (name: string) => {
    const start = compose.indexOf(`\n  ${name}:\n`);
    expect(start, name).toBeGreaterThan(-1);
    const rest = compose.slice(start + 1);
    const end = rest.slice(1).search(/\n(?: {2}[a-z][\w-]*:\n|[a-z])/);
    return end < 0 ? rest : rest.slice(0, end + 1);
  };
  const healthcheck = (name: string): Check => {
    const block = service(name);
    const hc = block.slice(block.indexOf('    healthcheck:\n'));
    expect(block).toContain('    healthcheck:\n');
    const field = (key: string) => {
      const m = hc.match(new RegExp(`\\n {6}${key}: *(\\S+)`));
      expect(m, `${name} ${key}`).toBeTruthy();
      return m![1]!;
    };
    return {
      interval: seconds(field('interval')),
      retries: Number(field('retries')),
      startPeriod: seconds(field('start_period')),
      startInterval: seconds(field('start_interval')),
    };
  };

  for (const name of ['kawal-watch', 'kawal-bot']) {
    it(`${name} checks every five minutes or more and every few seconds while starting`, () => {
      expectPolicy(healthcheck(name), 300, 900);
    });
  }

  it('kawal-api keeps the image health check', () => {
    expect(service('kawal-api')).not.toContain('healthcheck:');
  });
});

describe('watch-health', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kawal-watch-health-'));
  const beat = join(dir, 'beat');
  writeFileSync(join(dir, 'limits.json'), JSON.stringify({ watch: { heartbeatFile: beat, heartbeatMaxAgeSeconds: 120 } }));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const status = () =>
    spawnSync(process.execPath, ['--import', 'tsx', join(here, '../src/watch-health.ts')], {
      env: { PATH: process.env.PATH, KAWAL_CONFIG_DIR: dir },
      encoding: 'utf8',
    }).status;

  it('is unhealthy without a heartbeat file', () => {
    expect(status()).toBe(1);
  });

  it('is healthy with a fresh heartbeat', () => {
    writeFileSync(beat, '');
    expect(status()).toBe(0);
  });

  it('is unhealthy with a stale heartbeat', () => {
    writeFileSync(beat, '');
    const old = new Date(Date.now() - 600_000);
    utimesSync(beat, old, old);
    expect(status()).toBe(1);
  });
});

describe('deploy script', () => {
  it('waits for every container to be healthy and fails when one is not', () => {
    const script = read('deploy/deploy.sh');
    expect(script).toContain('Health.Status');
    expect(script).toMatch(/for c in kawal-api kawal-watch kawal-bot; do/);
    expect(script).toMatch(/\[ -z "\$unhealthy" \] \|\| exit 1/);
  });
});
