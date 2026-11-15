// Token verdict history for A4 (PRD 4.8: "the verdict of a held token got worse"). The API records every
// finished token check; the kawal-watch process reads the changes after its own cursor. Only the token, its
// verdict and the block are kept: public chain facts, nothing about who asked.
import { DatabaseSync } from 'node:sqlite';

export interface VerdictChange {
  seq: number;
  token: string;
  from: number;
  to: number;
  block: number;
}

export class VerdictLog {
  private readonly db: DatabaseSync;

  constructor(file: string, private readonly now: () => number = Date.now) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS verdicts (token TEXT PRIMARY KEY, verdict INTEGER NOT NULL, block INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS verdict_changes (seq INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT NOT NULL,
        from_v INTEGER NOT NULL, to_v INTEGER NOT NULL, block INTEGER NOT NULL, created INTEGER NOT NULL);
    `);
  }

  close(): void {
    this.db.close();
  }

  /**
   * Stores the latest verdict; returns true when it is worse (higher) than the last one recorded. A report
   * from an older block than the stored one is ignored, so a late cached answer never rolls a verdict back.
   */
  record(token: string, verdict: number, block: number): boolean {
    const key = token.toLowerCase();
    const prev = this.db.prepare('SELECT verdict, block FROM verdicts WHERE token = ?').get(key) as { verdict: number; block: number } | undefined;
    if (prev && block < prev.block) return false;
    this.db.prepare('INSERT INTO verdicts (token, verdict, block) VALUES (?, ?, ?) ON CONFLICT(token) DO UPDATE SET verdict = excluded.verdict, block = excluded.block').run(key, verdict, block);
    if (!prev || verdict <= prev.verdict) return false;
    this.db.prepare('INSERT INTO verdict_changes (token, from_v, to_v, block, created) VALUES (?, ?, ?, ?, ?)').run(key, prev.verdict, verdict, block, this.now());
    return true;
  }

  /** Worsening changes after `seq`, oldest first. */
  changesAfter(seq: number, limit: number): VerdictChange[] {
    return this.db
      .prepare('SELECT seq, token, from_v AS "from", to_v AS "to", block FROM verdict_changes WHERE seq > ? ORDER BY seq LIMIT ?')
      .all(seq, limit) as unknown as VerdictChange[];
  }

  /** Highest change number, so a first run starts after the history instead of replaying it. */
  lastSeq(): number {
    return (this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM verdict_changes').get() as { n: number }).n;
  }
}
