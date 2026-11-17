// The pure parts of scripts/measure-coverage.ts: forge arguments and the summary table parser.
import { isAbsolute } from 'node:path';
import { describe, expect, it } from 'vitest';
import { coverageArgs, parseSummary } from '../../../scripts/lib/coverage.ts';

describe('coverageArgs', () => {
  const args = coverageArgs('../node_modules');
  const values = (flag: string) => args.flatMap((a, i) => (args[i - 1] === flag ? [a] : []));

  it('passes libraries and remappings as absolute paths', () => {
    expect(values('--lib-paths').every(isAbsolute)).toBe(true);
    const remaps = values('--remappings');
    expect(remaps.map((r) => r.split('=')[0]).sort()).toEqual(['@openzeppelin/contracts/', 'forge-std/']);
    expect(remaps.every((r) => isAbsolute(r.split('=')[1] ?? ''))).toBe(true);
    expect(args.join(' ')).not.toContain('../node_modules');
  });

  it('keeps fork suites out of the run and tests and scripts out of the report', () => {
    expect(values('--no-match-path')).toEqual(['test/{fork,spike}/**']);
    const skip = new RegExp(values('--no-match-coverage')[0] ?? '^$');
    for (const f of ['test/Router.t.sol', 'script/Deploy.s.sol', '/x/node_modules/forge-std/src/Test.sol']) {
      expect(skip.test(f)).toBe(true);
    }
    expect(skip.test('src/KawalRouter.sol')).toBe(false);
  });
});

describe('parseSummary', () => {
  it('reads src rows and the total, ignoring other files and borders', () => {
    const text = [
      '|------+------|',
      '| script/KawalConfig.sol | 31.25% (10/32) | 25.00% (9/36) |',
      '| src/KawalAttest.sol | 100.00% (20/20) | 100.00% (27/27) |',
      '| Total | 100.00% (20/20) | 100.00% (27/27) |',
    ].join('\n');
    expect(parseSummary(text)).toEqual([
      { file: 'src/KawalAttest.sol', cells: ['100.00% (20/20)', '100.00% (27/27)'] },
      { file: 'Total', cells: ['100.00% (20/20)', '100.00% (27/27)'] },
    ]);
  });
});
