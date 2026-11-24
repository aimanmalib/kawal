// Usage counters for /v1/stats (PRD 4.11, K16): one number per counter per UTC day, and the set of token
// addresses checked. No IPs, no request bodies, no transactions: only that a public request happened.
import { DatabaseSync } from 'node:sqlite';
import type { UsageRow, UsageSummary } from './exclude.js';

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

  /** Every counted (day, counter) row, and how many distinct tokens were first checked on each UTC day. */
  summary(): UsageSummary {
    const rows = this.db.prepare('SELECT day, kind, n FROM counts ORDER BY day, kind').all() as unknown as UsageRow[];
    const tokensByDay: Record<string, number> = {};
    for (const r of this.db.prepare("SELECT strftime('%Y-%m-%d', first / 1000, 'unixepoch') AS day, COUNT(*) AS n FROM tokens GROUP BY day").all() as { day: string; n: number }[]) {
      tokensByDay[r.day] = r.n;
    }
    return { rows, tokensByDay };
  }
}
