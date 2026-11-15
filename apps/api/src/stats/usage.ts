// Usage counters for /v1/stats (PRD 4.11, K16): one number per counter per UTC day, and the set of token
// addresses checked. No IPs, no request bodies, no transactions: only that a public request happened.
import { DatabaseSync } from 'node:sqlite';

export class UsageStore {
  private readonly db: DatabaseSync;

  constructor(file: string, private readonly now: () => number = Date.now) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS counts (day TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, kind));
      CREATE TABLE IF NOT EXISTS tokens (token TEXT PRIMARY KEY, first INTEGER NOT NULL);
    `);
  }

  close(): void {
    this.db.close();
  }

  bump(kind: string): void {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    this.db.prepare('INSERT INTO counts (day, kind, n) VALUES (?, ?, 1) ON CONFLICT(day, kind) DO UPDATE SET n = n + 1').run(day, kind);
  }

  sawToken(token: string): void {
    this.db.prepare('INSERT OR IGNORE INTO tokens (token, first) VALUES (?, ?)').run(token.toLowerCase(), this.now());
  }

  /** Totals per counter, the last `days` days per counter, distinct tokens, and the first counted day. */
  summary(days: number): { since: string | null; totals: Record<string, number>; daily: { day: string; kind: string; n: number }[]; uniqueTokens: number } {
    const totals: Record<string, number> = {};
    for (const r of this.db.prepare('SELECT kind, SUM(n) AS n FROM counts GROUP BY kind').all() as { kind: string; n: number }[]) totals[r.kind] = r.n;
    const from = new Date(this.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
    const daily = this.db.prepare('SELECT day, kind, n FROM counts WHERE day >= ? ORDER BY day, kind').all(from) as { day: string; kind: string; n: number }[];
    const since = (this.db.prepare('SELECT MIN(day) AS d FROM counts').get() as { d: string | null }).d;
    const uniqueTokens = (this.db.prepare('SELECT COUNT(*) AS n FROM tokens').get() as { n: number }).n;
    return { since, totals, daily, uniqueTokens };
  }
}
