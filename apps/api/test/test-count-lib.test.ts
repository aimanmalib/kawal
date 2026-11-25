// The pure parts of scripts/measure-tests.ts: counts from vitest JSON and forge output, and the MEASURED.md lines.
import { describe, expect, it } from 'vitest';
import { forgeCount, testLines, vitestCount } from '../../../scripts/lib/test-count.ts';

describe('test counts', () => {
  it('reads passed and failed from a vitest JSON report', () => {
    expect(vitestCount('a', { numPassedTests: 5, numFailedTests: 1, numPendingTests: 2 })).toEqual({ name: 'a', passed: 5, failed: 1 });
    expect(() => vitestCount('a', { testResults: [] })).toThrow(/not a vitest JSON report/);
  });

  it('takes the last summary line forge prints', () => {
    const out = 'Suite result: ok. 3 passed\nRan 2 test suites in 1s: 3 tests passed, 0 failed\nRan 9 test suites in 4s (9s CPU time): 91 tests passed, 0 failed, 0 skipped (91 total tests)\n';
    expect(forgeCount(out)).toEqual({ name: 'contracts', passed: 91, failed: 0 });
    expect(() => forgeCount('compiling...')).toThrow(/no test summary/);
  });

  it('adds every suite into one total and splits contracts from the rest', () => {
    const lines = testLines([
      { name: '@kawal/api', passed: 10, failed: 0 },
      { name: 'kawal-sdk', passed: 4, failed: 1 },
      { name: 'contracts', passed: 7, failed: 0 },
    ]);
    expect(lines[0]).toBe('- Tests: 21 passed, 1 failed');
    expect(lines[1]).toBe('- Contract tests (forge): 7 passed; API, web app and SDK tests (vitest): 14 passed');
    expect(lines).toContain('- `kawal-sdk`: 4 passed, 1 failed');
  });
});
