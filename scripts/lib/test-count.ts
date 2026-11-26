// The pure part of scripts/measure-tests.ts: test counts from a vitest JSON report and from forge's summary line,
// and the MEASURED.md lines they become.
export interface SuiteCount {
  /** Workspace package name, or "contracts" for the forge suites. */
  name: string;
  passed: number;
  failed: number;
  /** Skipped and todo tests: neither passed nor failed, but a clean run of the gate should have none. */
  skipped: number;
}

/** Counts from `vitest run --reporter=json`; skipped (pending) and todo tests count as skipped. */
export function vitestCount(name: string, report: unknown): SuiteCount {
  const r = report as { numPassedTests?: unknown; numFailedTests?: unknown; numPendingTests?: unknown; numTodoTests?: unknown };
  if (typeof r?.numPassedTests !== 'number' || typeof r?.numFailedTests !== 'number') throw new Error(`${name}: not a vitest JSON report`);
  const n = (v: unknown) => (typeof v === 'number' ? v : 0);
  return { name, passed: r.numPassedTests, failed: r.numFailedTests, skipped: n(r.numPendingTests) + n(r.numTodoTests) };
}

/** Counts from the last "Ran N test suites … X tests passed, Y failed" line `forge test` prints. */
export function forgeCount(output: string): SuiteCount {
  const all = [...output.matchAll(/(\d+) tests passed, (\d+) failed(?:, (\d+) skipped)?/g)];
  const last = all.at(-1);
  if (!last) throw new Error('forge printed no test summary');
  return { name: 'contracts', passed: Number(last[1]), failed: Number(last[2]), skipped: Number(last[3] ?? 0) };
}

export function testLines(suites: SuiteCount[]): string[] {
  const sum = (k: 'passed' | 'failed' | 'skipped', list = suites) => list.reduce((n, s) => n + s[k], 0);
  const contracts = suites.filter((s) => s.name === 'contracts');
  const rest = suites.filter((s) => s.name !== 'contracts');
  return [
    `- Tests: ${sum('passed')} passed, ${sum('failed')} failed`,
    `- Contract tests (forge): ${sum('passed', contracts)} passed; API, web app and SDK tests (vitest): ${sum('passed', rest)} passed`,
    `- Skipped: ${sum('skipped')}`,
    ...suites.map((s) => `- \`${s.name}\`: ${s.passed} passed, ${s.failed} failed, ${s.skipped} skipped`),
  ];
}
