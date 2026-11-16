// scripts/retry-on-signal.sh: one retry after an outside SIGTERM/SIGKILL, never after a real failure.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const script = resolve(dirname(fileURLToPath(import.meta.url)), '../../../scripts/retry-on-signal.sh');
const dir = mkdtempSync(join(tmpdir(), 'kawal-retry-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// The command appends one line per run to a counter file, then behaves as told for the first run.
const run = (name: string, firstRun: string) => {
  const count = join(dir, name);
  const cmd = `echo x >> '${count}'; if [ "$(wc -l < '${count}')" -eq 1 ]; then ${firstRun}; fi; echo ok`;
  const r = spawnSync('bash', [script, 'bash', '-c', cmd], { encoding: 'utf8' });
  const runs = existsSync(count) ? readFileSync(count, 'utf8').trim().split('\n').length : 0;
  return { status: r.status, runs, stdout: r.stdout };
};

describe('scripts/retry-on-signal.sh', () => {
  it('runs once when the command passes', () => {
    expect(run('pass', 'true')).toMatchObject({ status: 0, runs: 1 });
  });

  it('retries once when the command is killed by SIGTERM', () => {
    expect(run('term', 'kill -TERM $$')).toMatchObject({ status: 0, runs: 2 });
  });

  it('retries once when pnpm reports a script killed by a signal', () => {
    const r = run('pnpm', "echo 'Command failed with signal SIGTERM.'; exit 1");
    expect(r).toMatchObject({ status: 0, runs: 2 });
  });

  it('does not retry a real failure and keeps its exit code', () => {
    expect(run('fail', 'exit 3')).toMatchObject({ status: 3, runs: 1 });
  });

  it('retries at most once', () => {
    const count = join(dir, 'always');
    const r = spawnSync('bash', [script, 'bash', '-c', `echo x >> '${count}'; kill -TERM $$`], { encoding: 'utf8' });
    expect(r.status).toBe(143);
    expect(readFileSync(count, 'utf8').trim().split('\n')).toHaveLength(2);
  });
});
