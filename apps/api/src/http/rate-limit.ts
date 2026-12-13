// Fixed-window request counter per client IP, kept in memory (one API process). Old windows are
// dropped as they expire; the map is bounded so a flood of addresses cannot grow it without limit.
export class RateLimiter {
  private readonly hits = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxKeys: number,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Returns 0 when allowed, otherwise the seconds until the client may try again. `times` multiplies the limit for
   * this request: a live API key passes its plan's `limitsTimes` (decision 0073), everyone else 1.
   */
  take(key: string, times = 1): number {
    const now = this.now();
    let h = this.hits.get(key);
    if (!h || now - h.start >= this.windowMs) {
      if (!h && this.hits.size >= this.maxKeys) this.prune(now);
      h = { start: now, count: 0 };
      this.hits.set(key, h);
    }
    if (h.count >= this.limit * times) return Math.max(1, Math.ceil((h.start + this.windowMs - now) / 1000));
    h.count++;
    return 0;
  }

  /** Gives back one counted request of the current window, for a request that turned out not to count (decision 0077). */
  refund(key: string): void {
    const h = this.hits.get(key);
    if (h && h.count > 0) h.count--;
  }

  private prune(now: number): void {
    for (const [k, v] of this.hits) if (now - v.start >= this.windowMs) this.hits.delete(k);
    while (this.hits.size >= this.maxKeys) this.hits.delete(this.hits.keys().next().value!);
  }
}
