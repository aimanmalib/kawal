// Pure parts of scripts/measure-coverage.ts, kept apart so the offline tests can import them.
import { resolve } from 'node:path';

export interface Row {
  file: string;
  cells: string[];
}

/**
 * Arguments for `forge coverage` on the offline suites of contracts/.
 * Libraries are passed as absolute paths: forge's coverage front end otherwise reaches forge-std both as
 * `../node_modules/...` and as an absolute path and stops with "identifier already declared".
 * Deployment scripts are left out of the report so the total covers contracts/src only.
 */
export function coverageArgs(nodeModules: string): string[] {
  const nm = resolve(nodeModules);
  return [
    'coverage',
    '--no-match-path',
    'test/{fork,spike}/**',
    '--no-match-coverage',
    '(test|script|node_modules)/',
    '--lib-paths',
    nm,
    '--remappings',
    `forge-std/=${nm}/forge-std/src/`,
    '--remappings',
    `@openzeppelin/contracts/=${nm}/@openzeppelin/contracts/`,
    '--report',
    'summary',
  ];
}

/** Rows of the summary table for files under src/ plus the Total row. */
export function parseSummary(text: string): Row[] {
  const rows: Row[] = [];
  for (const line of text.split('\n')) {
    const m = /^\|\s*(src\/\S+|Total)\s*\|(.*)\|\s*$/.exec(line);
    const [, file, rest] = m ?? [];
    if (!file || rest === undefined) continue;
    rows.push({ file, cells: rest.split('|').map((c) => c.trim()) });
  }
  return rows;
}
