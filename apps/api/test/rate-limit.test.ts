import { describe, expect, it } from 'vitest';
import { RateLimiter } from '../src/http/rate-limit.js';

describe('RateLimiter', () => {
  it('allows the limit per window, then says how long to wait', () => {
    let now = 0;
    const rl = new RateLimiter(2, 60_000, 100, () => now);
    expect(rl.take('a')).toBe(0);
    expect(rl.take('a')).toBe(0);
    expect(rl.take('a')).toBe(60);
    expect(rl.take('b')).toBe(0);
    now = 59_500;
    expect(rl.take('a')).toBe(1);
    now = 60_000;
    expect(rl.take('a')).toBe(0);
  });

  it('stays bounded when many clients appear', () => {
    let now = 0;
    const rl = new RateLimiter(1, 1000, 3, () => now);
    for (const k of ['a', 'b', 'c', 'd', 'e']) expect(rl.take(k)).toBe(0);
    now = 10;
    // 'a' was evicted to make room, so it starts a new window rather than growing the map.
    expect(rl.take('e')).toBe(1);
    expect((rl as unknown as { hits: Map<string, unknown> }).hits.size).toBeLessThanOrEqual(3);
  });
});
