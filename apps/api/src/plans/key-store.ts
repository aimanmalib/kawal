// API keys for paid plans (decision 0073), kept in keys.sqlite in KAWAL_DATA_DIR. A key is 32 random bytes in
// base64url, returned once; only its SHA-256 is stored, with the account, the plan and the second the plan was paid
// until when the key was made. A request's key is found by the first 16 hex digits of its hash, then the whole hash is
// compared in constant time. One account holds one key: a new key replaces the account's older one. The messages
// signed to get a key are remembered here until they expire, so each one is used once.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export interface ApiKey {
  account: string;
  planId: number;
  /** Unix seconds: the key stops working at this second. */
  paidUntil: number;
}

const LOOKUP_HEX = 16;

export const keyHash = (key: string): string => createHash('sha256').update(key, 'utf8').digest('hex');

export class KeyStore {
  private readonly db: DatabaseSync;

  constructor(file: string, private readonly now: () => number = Date.now) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS api_keys (
        lookup TEXT NOT NULL,
        hash TEXT NOT NULL,
        account TEXT NOT NULL,
        plan_id INTEGER NOT NULL,
        paid_until INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS api_keys_lookup ON api_keys (lookup);
      CREATE INDEX IF NOT EXISTS api_keys_account ON api_keys (account);
      CREATE TABLE IF NOT EXISTS key_nonces (nonce TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
    `);
  }

  close(): void {
    this.db.close();
  }

  /** A new key for `account`; any older key of the account stops working. The key itself is not kept. */
  issue(account: string, planId: number, paidUntil: number): string {
    const key = randomBytes(32).toString('base64url');
    const hash = keyHash(key);
    const who = account.toLowerCase();
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM api_keys WHERE account = ?').run(who);
      this.db.prepare('INSERT INTO api_keys (lookup, hash, account, plan_id, paid_until, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(hash.slice(0, LOOKUP_HEX), hash, who, planId, paidUntil, this.now());
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return key;
  }

  /** The key's account, plan and end, whether or not it has ended; null for a key this store never issued. */
  find(key: string): ApiKey | null {
    if (typeof key !== 'string' || key.length === 0 || key.length > 200) return null;
    const hash = Buffer.from(keyHash(key), 'hex');
    const rows = this.db.prepare('SELECT hash, account, plan_id, paid_until FROM api_keys WHERE lookup = ?').all(hash.toString('hex').slice(0, LOOKUP_HEX)) as unknown as {
      hash: string;
      account: string;
      plan_id: number;
      paid_until: number;
    }[];
    for (const r of rows) {
      if (timingSafeEqual(Buffer.from(r.hash, 'hex'), hash)) return { account: r.account, planId: r.plan_id, paidUntil: r.paid_until };
    }
    return null;
  }

  /** Marks a signed message's nonce as used; false when it was used before. Forgets nonces that have expired. */
  useNonce(nonce: string, expiresAt: number): boolean {
    this.db.prepare('DELETE FROM key_nonces WHERE expires_at <= ?').run(this.now());
    return Number(this.db.prepare('INSERT OR IGNORE INTO key_nonces (nonce, expires_at) VALUES (?, ?)').run(nonce, expiresAt).changes) === 1;
  }
}
