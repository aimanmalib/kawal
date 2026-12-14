// Where the guarded-swap scan for /v1/stats has got to, kept on disk so a restart goes on from the last block read
// instead of reading every block since the router was deployed again (decision 0079). Only counts are kept, and a
// SHA-256 of each outside wallet so distinct wallets can still be counted: no wallet addresses and no transactions.
// The saved state belongs to one router, deploy block and list of internal wallets; when any of them changes the
// state is dropped and the scan starts over, so a wallet moved to the internal list is never counted the old way.
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export interface SwapProgressState {
  next: number;
  swaps: number;
  internalSwaps: number;
  /** SHA-256 of each distinct outside wallet seen so far. */
  wallets: string[];
}

export const walletHash = (address: string): string => createHash('sha256').update(address.toLowerCase()).digest('hex');

/** One string that changes when the router, its deploy block or the internal wallet list changes. */
export function scanKey(router: string, routerBlock: number, internalWallets: readonly string[]): string {
  const internal = [...new Set(internalWallets.map((a) => a.toLowerCase()))].sort();
  return createHash('sha256').update(JSON.stringify([router.toLowerCase(), routerBlock, internal])).digest('hex');
}

export class SwapProgress {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS progress (id INTEGER PRIMARY KEY CHECK (id = 1), key TEXT NOT NULL, next INTEGER NOT NULL,
        swaps INTEGER NOT NULL, internal_swaps INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS wallets (hash TEXT PRIMARY KEY);
    `);
  }

  close(): void {
    this.db.close();
  }

  /** The saved state for this key, or null (nothing saved, or saved for another router or wallet list: dropped). */
  load(key: string): SwapProgressState | null {
    const row = this.db.prepare('SELECT key, next, swaps, internal_swaps FROM progress WHERE id = 1').get() as
      | { key: string; next: number; swaps: number; internal_swaps: number }
      | undefined;
    if (!row) return null;
    if (row.key !== key) {
      this.db.exec('BEGIN; DELETE FROM progress; DELETE FROM wallets; COMMIT;');
      return null;
    }
    const wallets = (this.db.prepare('SELECT hash FROM wallets').all() as { hash: string }[]).map((r) => r.hash);
    return { next: row.next, swaps: row.swaps, internalSwaps: row.internal_swaps, wallets };
  }

  /** Records one more block range read: the totals after it and the wallets first seen in it, in one transaction. */
  save(key: string, state: Omit<SwapProgressState, 'wallets'>, newWallets: readonly string[]): void {
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          'INSERT INTO progress (id, key, next, swaps, internal_swaps) VALUES (1, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET key = excluded.key, next = excluded.next, swaps = excluded.swaps, internal_swaps = excluded.internal_swaps',
        )
        .run(key, state.next, state.swaps, state.internalSwaps);
      const add = this.db.prepare('INSERT OR IGNORE INTO wallets (hash) VALUES (?)');
      for (const w of newWallets) add.run(w);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
}
