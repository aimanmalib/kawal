// The token board kept on disk (board.sqlite in KAWAL_DATA_DIR): the token list from the last QIEDEX read
// and the last report for every token checked. A restart or a slow RPC never empties the board: requests
// answer from here, and only the scheduled sweep changes it. Public chain facts only, nothing about who asked.
import { DatabaseSync } from 'node:sqlite';
import type { CheckedReport } from './service.js';

export type StoredReport = Omit<CheckedReport, 'cached'>;

export interface StoredBoard {
  at: number;
  /** false when the last read could not read every pool; the sweep reads it again sooner. */
  complete: boolean;
  tokens: { token: string; pairs: string[] }[];
}

export class BoardStore {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS board_tokens (token TEXT PRIMARY KEY, pairs TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS board_meta (id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER NOT NULL, complete INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS reports (token TEXT PRIMARY KEY, checked_at INTEGER NOT NULL, report TEXT NOT NULL);
    `);
  }

  close(): void {
    this.db.close();
  }

  board(): StoredBoard | null {
    const meta = this.db.prepare('SELECT at, complete FROM board_meta WHERE id = 1').get() as { at: number; complete: number } | undefined;
    if (!meta) return null;
    const rows = this.db.prepare('SELECT token, pairs FROM board_tokens ORDER BY token').all() as { token: string; pairs: string }[];
    return { at: meta.at, complete: meta.complete === 1, tokens: rows.map((r) => ({ token: r.token, pairs: JSON.parse(r.pairs) as string[] })) };
  }

  /** Replaces the token list in one transaction, so a reader sees the old list or the new one, never half. */
  saveBoard(b: StoredBoard): void {
    this.db.exec('BEGIN');
    try {
      this.db.exec('DELETE FROM board_tokens');
      const put = this.db.prepare('INSERT INTO board_tokens (token, pairs) VALUES (?, ?)');
      for (const t of b.tokens) put.run(t.token, JSON.stringify(t.pairs));
      this.db
        .prepare('INSERT INTO board_meta (id, at, complete) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at, complete = excluded.complete')
        .run(b.at, b.complete ? 1 : 0);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /** Keeps a report unless one from a later block is already stored. */
  saveReport(r: StoredReport): void {
    const prev = this.report(r.token);
    if (prev && prev.block > r.block) return;
    this.db
      .prepare('INSERT INTO reports (token, checked_at, report) VALUES (?, ?, ?) ON CONFLICT(token) DO UPDATE SET checked_at = excluded.checked_at, report = excluded.report')
      .run(r.token, r.checkedAt, JSON.stringify(r));
  }

  report(token: string): StoredReport | null {
    const row = this.db.prepare('SELECT report FROM reports WHERE token = ?').get(token.toLowerCase()) as { report: string } | undefined;
    return row ? (JSON.parse(row.report) as StoredReport) : null;
  }
}
