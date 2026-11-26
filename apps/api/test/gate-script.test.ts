// The gate must compile the contracts before the unit tests: the SDK registry test reads contracts/out, and on a
// clean checkout (CI, a judge's clone) there is no build yet, so running the tests first would skip it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const gate = readFileSync(new URL('../../../scripts/gerbang-ujian.sh', import.meta.url), 'utf8');
const commands = gate.split('\n').filter((l) => !l.trimStart().startsWith('#'));
const lineOf = (re: RegExp) => commands.findIndex((l) => re.test(l));

describe('scripts/gerbang-ujian.sh', () => {
  it('runs forge build before the vitest suites', () => {
    const build = lineOf(/\(cd contracts && forge build\b/);
    const tests = lineOf(/pnpm -r .*run test\b/);
    expect(build).toBeGreaterThanOrEqual(0);
    expect(tests).toBeGreaterThanOrEqual(0);
    expect(build).toBeLessThan(tests);
  });

  it('sets KAWAL_GATE=1 before the vitest suites, so a missing build fails instead of skipping', () => {
    const flag = lineOf(/^export KAWAL_GATE=1$/);
    expect(flag).toBeGreaterThanOrEqual(0);
    expect(flag).toBeLessThan(lineOf(/pnpm -r .*run test\b/));
  });
});
