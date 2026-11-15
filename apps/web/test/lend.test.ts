import { describe, expect, it } from 'vitest';
import { healthIfQieMoves, healthTone } from '../src/lib/lend';
import { parseRoute } from '../src/lib/router';

describe('/lend', () => {
  it('routes with and without an owner', () => {
    expect(parseRoute('/lend')).toEqual({ page: 'lend', owner: null });
    expect(parseRoute('/lend/alice.qie/')).toEqual({ page: 'lend', owner: 'alice.qie' });
    expect(parseRoute('/lend/a/b')).toEqual({ page: 'notFound' });
  });

  it('scales only QIE-priced values with the slider', () => {
    const s = { collateralQie: 100, collateralOther: 20, borrowQie: 10, borrowOther: 50 };
    expect(healthIfQieMoves(s, 0)).toBeCloseTo(2, 9);
    expect(healthIfQieMoves(s, -50)).toBeCloseTo(70 / 55, 9);
    expect(healthIfQieMoves({ ...s, borrowQie: 0, borrowOther: 0 }, 10)).toBeNull();
  });

  it('tones health against 1 and the alert line', () => {
    expect(healthTone(0.99, 1.25)).toBe('danger');
    expect(healthTone(1.2, 1.25)).toBe('caution');
    expect(healthTone(1.25, 1.25)).toBe('ok');
    expect(healthTone(null, 1.25)).toBe('ok');
  });
});
