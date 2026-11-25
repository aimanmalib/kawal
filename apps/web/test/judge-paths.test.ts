// The oracle panel quotes KawalRouter's committed source, and the four ways in resolve their link kinds.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import judge from '../../../config/judge.json';
import { pathHref } from '../src/components/JudgePaths';
import { functionExcerpt } from '../src/lib/source';

const source = readFileSync(join(import.meta.dirname, '..', '..', '..', 'contracts', 'src', 'KawalRouter.sol'), 'utf8');

describe('functionExcerpt', () => {
  it('quotes the oracle check with its doc comment, from the first line to the closing brace', () => {
    const x = functionExcerpt(source, judge.oracle.function)!;
    const lines = source.split('\n');
    expect(lines[x.start - 1]).toMatch(/^\s*\/\/\//);
    expect(lines[x.start]).toContain(`function ${judge.oracle.function}(`);
    expect(lines[x.end - 1]).toBe('    }');
    expect(x.text).toContain('revert OracleDeviation');
    expect(x.text.split('\n')).toHaveLength(x.end - x.start + 1);
    expect(x.text.startsWith('///')).toBe(true);
  });

  it('is null for a function that is not there or never closes', () => {
    expect(functionExcerpt(source, 'noSuchFunction')).toBeNull();
    expect(functionExcerpt('contract C {\n    function f() {\n', 'f')).toBeNull();
  });

  it('does not take a longer name for the one asked', () => {
    const src = 'contract C {\n    function fOther() {\n    }\n    function f() {\n        x;\n    }\n}';
    expect(functionExcerpt(src, 'f')).toEqual({ start: 4, end: 6, text: 'function f() {\n    x;\n}' });
  });
});

describe('pathHref', () => {
  it('tells app paths, anchors, files, examples and the repository apart', () => {
    expect(pathHref('/swap')).toEqual({ href: '/swap', kind: 'app' });
    expect(pathHref('#oracle')).toEqual({ href: '#oracle', kind: 'plain' });
    expect(pathHref('/demo.mp4')).toEqual({ href: '/demo.mp4', kind: 'plain' });
    expect(pathHref('repo:/tree/main/contracts')).toEqual({ href: judge.repo + '/tree/main/contracts', kind: 'out' });
    expect(pathHref('example:approve').href).toMatch(/^\/tx\?.*run=1/);
    expect(pathHref('example:approve').kind).toBe('app');
  });

  it('gives every path a letter and at least one link', () => {
    expect(judge.paths.map((p) => p.letter)).toEqual(['A', 'B', 'C', 'D']);
    for (const p of judge.paths) expect(p.links.length).toBeGreaterThan(0);
  });
});
