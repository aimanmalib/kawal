// The helpers scripts/measure-*.ts use to write docs/MEASURED.md (pure parts only; the scripts themselves call live services).
import { describe, expect, it } from 'vitest';
import { cell, percentile, seconds, uptimeSummary, withSection } from '../../../scripts/lib/measured.ts';

describe('withSection', () => {
  const doc = '# Measured\n\n<!-- a:start -->\nold\n<!-- a:end -->\n';
  it('replaces only the named section', () => {
    expect(withSection(doc, 'a', ['new $& $1'])).toBe('# Measured\n\n<!-- a:start -->\nnew $& $1\n<!-- a:end -->\n');
  });
  it('appends a section that is not there yet', () => {
    expect(withSection(doc, 'b', ['x'])).toBe(`${doc}\n<!-- b:start -->\nx\n<!-- b:end -->\n`);
  });
});

describe('percentile', () => {
  it('uses the nearest rank', () => {
    const v = Array.from({ length: 50 }, (_, i) => 50 - i);
    expect(percentile(v, 50)).toBe(25);
    expect(percentile(v, 95)).toBe(48);
    expect(percentile([7], 95)).toBe(7);
    expect(percentile([], 50)).toBeNaN();
  });
});

describe('uptimeSummary', () => {
  it('counts up checks and checks that did not run', () => {
    const s = uptimeSummary(['1000 up', '1300 down', 'junk', '', '1900 up'], 5);
    expect(s).toEqual({ checks: 3, up: 2, firstAt: 1000, lastAt: 1900, expected: 4, pct: (100 * 2) / 3 });
  });
  it('reports nothing for an empty log', () => {
    expect(uptimeSummary([], 5)).toMatchObject({ checks: 0, expected: 0, firstAt: null });
  });
});

describe('cell and seconds', () => {
  it('strips markup and pipes from chain text', () => {
    expect(cell('<b>A|B</b>`x`')).toBe('bABbx');
    expect(cell(null)).toBe('n/a');
    expect(cell('x'.repeat(40))).toHaveLength(24);
  });
  it('prints seconds with one decimal', () => {
    expect(seconds(1234)).toBe('1.2 s');
    expect(seconds(Number.NaN)).toBe('n/a');
  });
});
