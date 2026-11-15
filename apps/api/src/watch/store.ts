// Watch subscriptions, alerts, webhook deliveries and the block cursor in one SQLite file shared by the API
// (creates and deletes subscriptions, reads feeds) and the kawal-watch process (writes alerts, delivers).
// Delete tokens are stored as SHA-256 only; client IPs only as a hash, for the daily subscription limit.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export interface Subscription {
  id: string;
  address: string;
  webhook: string | null;
  webhookSecret: string | null;
  locale: string;
  created: number;
}

export interface AlertRow {
  seq: number;
  subId: string | null;
  code: string;
  block: number;
  tx: string | null;
  params: Record<string, string | number | boolean | null>;
  created: number;
}

export interface NewAlert {
  /** null = the global (market-wide) feed. */
  subId: string | null;
  code: string;
  block: number;
  tx: string | null;
  /** Distinguishes alerts from one transaction (log index, feed name); part of the dedupe key. */
  key: string;
  params: AlertRow['params'];
}

export interface Delivery {
  seq: number;
  subId: string;
  attempts: number;
  url: string;
  secret: string;
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const token = (bytes: number) => randomBytes(bytes).toString('base64url');

export class WatchStore {
  private readonly db: DatabaseSync;

  constructor(file: string, private readonly now: () => number = Date.now) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS subs (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, address TEXT NOT NULL,
        webhook TEXT, webhook_secret TEXT, locale TEXT NOT NULL, ip_hash TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS subs_address ON subs (address);
      CREATE INDEX IF NOT EXISTS subs_ip ON subs (ip_hash, created);
      CREATE TABLE IF NOT EXISTS alerts (seq INTEGER PRIMARY KEY AUTOINCREMENT, sub_id TEXT, code TEXT NOT NULL,
        block INTEGER NOT NULL, tx TEXT, dedupe TEXT NOT NULL UNIQUE, params TEXT NOT NULL, created INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS alerts_sub ON alerts (sub_id, seq);
      CREATE TABLE IF NOT EXISTS deliveries (seq INTEGER NOT NULL, sub_id TEXT NOT NULL, attempts INTEGER NOT NULL,
        next_at INTEGER NOT NULL, done INTEGER NOT NULL, PRIMARY KEY (seq, sub_id));
      CREATE TABLE IF NOT EXISTS state (name TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
  }

  close(): void {
    this.db.close();
  }

  /** Subscriptions made from this IP in the last 24 hours. */
  createdToday(ip: string): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM subs WHERE ip_hash = ? AND created > ?').get(sha256(ip), this.now() - 86_400_000) as { n: number };
    return row.n;
  }

  count(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM subs').get() as { n: number }).n;
  }

  /** Creates a subscription; the delete token and webhook secret are only ever returned here. */
  create(input: { address: string; webhook: string | null; locale: string; ip: string }): Subscription & { token: string } {
    const sub = {
      id: token(12),
      address: input.address.toLowerCase(),
      webhook: input.webhook,
      webhookSecret: input.webhook ? token(32) : null,
      locale: input.locale,
      created: this.now(),
    };
    const secret = token(24);
    this.db
      .prepare('INSERT INTO subs (id, token_hash, address, webhook, webhook_secret, locale, ip_hash, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(sub.id, sha256(secret), sub.address, sub.webhook, sub.webhookSecret, sub.locale, sha256(input.ip), sub.created);
    return { ...sub, token: secret };
  }

  get(id: string): Subscription | null {
    const row = this.db.prepare('SELECT id, address, webhook, webhook_secret, locale, created FROM subs WHERE id = ?').get(id) as
      | { id: string; address: string; webhook: string | null; webhook_secret: string | null; locale: string; created: number }
      | undefined;
    return row ? { id: row.id, address: row.address, webhook: row.webhook, webhookSecret: row.webhook_secret, locale: row.locale, created: row.created } : null;
  }

  /** Deletes when the token matches; returns false for an unknown id or a wrong token. */
  remove(id: string, secret: string): boolean {
    const row = this.db.prepare('SELECT token_hash FROM subs WHERE id = ?').get(id) as { token_hash: string } | undefined;
    if (!row) return false;
    const a = Buffer.from(row.token_hash, 'hex');
    const b = Buffer.from(sha256(secret), 'hex');
    if (!timingSafeEqual(a, b)) return false;
    this.db.prepare('DELETE FROM subs WHERE id = ?').run(id);
    this.db.prepare('DELETE FROM alerts WHERE sub_id = ?').run(id);
    this.db.prepare('DELETE FROM deliveries WHERE sub_id = ?').run(id);
    return true;
  }

  /** Watched address → subscription ids. */
  watched(): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const r of this.db.prepare('SELECT id, address FROM subs').all() as { id: string; address: string }[]) {
      out.set(r.address, [...(out.get(r.address) ?? []), r.id]);
    }
    return out;
  }

  /** Stores alerts (duplicates ignored) and queues a webhook delivery for each new one. Returns the new count. */
  addAlerts(alerts: NewAlert[]): number {
    const insert = this.db.prepare('INSERT OR IGNORE INTO alerts (sub_id, code, block, tx, dedupe, params, created) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const queue = this.db.prepare('INSERT OR IGNORE INTO deliveries (seq, sub_id, attempts, next_at, done) SELECT ?, id, 0, ?, 0 FROM subs WHERE id = ? AND webhook IS NOT NULL');
    let added = 0;
    this.db.exec('BEGIN');
    try {
      for (const a of alerts) {
        const r = insert.run(a.subId, a.code, a.block, a.tx, `${a.subId ?? '*'}|${a.code}|${a.tx ?? a.block}|${a.key}`, JSON.stringify(a.params), this.now());
        if (r.changes === 0) continue;
        added++;
        if (a.subId) queue.run(Number(r.lastInsertRowid), this.now(), a.subId);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return added;
  }

  /** Newest first; `subId` null = the global feed. */
  feed(subId: string | null, limit: number): AlertRow[] {
    const rows = (subId === null
      ? this.db.prepare('SELECT * FROM alerts WHERE sub_id IS NULL ORDER BY seq DESC LIMIT ?').all(limit)
      : this.db.prepare('SELECT * FROM alerts WHERE sub_id = ? ORDER BY seq DESC LIMIT ?').all(subId, limit)) as {
      seq: number; sub_id: string | null; code: string; block: number; tx: string | null; params: string; created: number;
    }[];
    return rows.map((r) => ({ seq: r.seq, subId: r.sub_id, code: r.code, block: r.block, tx: r.tx, params: JSON.parse(r.params) as AlertRow['params'], created: r.created }));
  }

  alert(seq: number): AlertRow | null {
    const r = this.db.prepare('SELECT * FROM alerts WHERE seq = ?').get(seq) as { seq: number; sub_id: string | null; code: string; block: number; tx: string | null; params: string; created: number } | undefined;
    return r ? { seq: r.seq, subId: r.sub_id, code: r.code, block: r.block, tx: r.tx, params: JSON.parse(r.params) as AlertRow['params'], created: r.created } : null;
  }

  dueDeliveries(limit: number): Delivery[] {
    return this.db
      .prepare(`SELECT d.seq, d.sub_id AS subId, d.attempts, s.webhook AS url, s.webhook_secret AS secret FROM deliveries d
        JOIN subs s ON s.id = d.sub_id WHERE d.done = 0 AND d.next_at <= ? ORDER BY d.next_at LIMIT ?`)
      .all(this.now(), limit) as unknown as Delivery[];
  }

  /** Records one attempt: delivered, retry at `retryAt`, or given up (retryAt null). */
  attempted(seq: number, subId: string, ok: boolean, retryAt: number | null): void {
    this.db
      .prepare('UPDATE deliveries SET attempts = attempts + 1, done = ?, next_at = ? WHERE seq = ? AND sub_id = ?')
      .run(ok ? 1 : retryAt === null ? 2 : 0, retryAt ?? this.now(), seq, subId);
  }

  getState(name: string): string | null {
    const r = this.db.prepare('SELECT value FROM state WHERE name = ?').get(name) as { value: string } | undefined;
    return r?.value ?? null;
  }

  setState(name: string, value: string): void {
    this.db.prepare('INSERT INTO state (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value').run(name, value);
  }

  /** Drops alerts and finished deliveries older than the retention period. */
  prune(retentionDays: number): void {
    const before = this.now() - retentionDays * 86_400_000;
    this.db.prepare('DELETE FROM deliveries WHERE done != 0 AND seq IN (SELECT seq FROM alerts WHERE created < ?)').run(before);
    this.db.prepare('DELETE FROM alerts WHERE created < ?').run(before);
  }
}
