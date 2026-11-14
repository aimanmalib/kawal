// Contract ABIs from the Blockscout explorer (`/api/v2/smart-contracts/<address>`), cached in SQLite for
// `explorer.abiCacheHours` (PRD 4.4). Unverified contracts are cached too, so the explorer is asked at most
// once per window. Lookups fail soft: an unreachable explorer only means less decoding, never a failed preview.
import { DatabaseSync } from 'node:sqlite';
import type { Abi } from 'viem';

export interface ContractInfo {
  verified: boolean;
  name: string | null;
  abi: Abi | null;
}

export type Fetcher = (url: string, timeoutMs: number) => Promise<{ status: number; body: unknown }>;

export const httpFetcher: Fetcher = async (url, timeoutMs) => {
  const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
  const body: unknown = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  return { status: res.status, body };
};

export interface ExplorerOptions {
  apiV2: string;
  cacheHours: number;
  timeoutMs: number;
  /** SQLite file; ':memory:' keeps the cache for the life of the process only. */
  dbFile: string;
  fetcher?: Fetcher;
  now?: () => number;
}

interface Row {
  verified: number;
  name: string | null;
  abi: string | null;
  fetched_at: number;
}

export class ExplorerAbis {
  private readonly db: DatabaseSync;
  private readonly fetcher: Fetcher;
  private readonly now: () => number;

  constructor(private readonly opts: ExplorerOptions) {
    this.db = new DatabaseSync(opts.dbFile);
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS contract_abi (address TEXT PRIMARY KEY, verified INTEGER NOT NULL, name TEXT, abi TEXT, fetched_at INTEGER NOT NULL)',
    );
    this.db.exec('CREATE TABLE IF NOT EXISTS contract_created (address TEXT PRIMARY KEY, created_at INTEGER, fetched_at INTEGER NOT NULL)');
    this.fetcher = opts.fetcher ?? httpFetcher;
    this.now = opts.now ?? Date.now;
  }

  close(): void {
    this.db.close();
  }

  /** Cached info, or null when the explorer could not be reached (not cached, asked again next time). */
  async get(address: string): Promise<ContractInfo | null> {
    const key = address.toLowerCase();
    const row = this.db.prepare('SELECT verified, name, abi, fetched_at FROM contract_abi WHERE address = ?').get(key) as
      | Row
      | undefined;
    if (row && this.now() - row.fetched_at < this.opts.cacheHours * 3_600_000) return fromRow(row);
    let info: ContractInfo;
    try {
      const { status, body } = await this.fetcher(`${this.opts.apiV2}/smart-contracts/${key}`, this.opts.timeoutMs);
      if (status === 404) info = { verified: false, name: null, abi: null };
      else if (status !== 200 || !body || typeof body !== 'object') return row ? fromRow(row) : null;
      else info = parse(body as Record<string, unknown>);
    } catch {
      return row ? fromRow(row) : null;
    }
    this.db
      .prepare('INSERT OR REPLACE INTO contract_abi (address, verified, name, abi, fetched_at) VALUES (?, ?, ?, ?, ?)')
      .run(key, info.verified ? 1 : 0, info.name, info.abi ? JSON.stringify(info.abi) : null, this.now());
    return info;
  }

  /**
   * Unix time the contract at `address` was created (from its creation transaction), or null when the
   * explorer does not know or cannot be reached. A known time never changes, so it is kept without expiry.
   */
  async createdAt(address: string): Promise<number | null> {
    const key = address.toLowerCase();
    const row = this.db.prepare('SELECT created_at, fetched_at FROM contract_created WHERE address = ?').get(key) as
      | { created_at: number | null; fetched_at: number }
      | undefined;
    if (row && (row.created_at !== null || this.now() - row.fetched_at < this.opts.cacheHours * 3_600_000)) return row.created_at;
    let createdAt: number | null = null;
    try {
      const addr = await this.fetcher(`${this.opts.apiV2}/addresses/${key}`, this.opts.timeoutMs);
      const body = (addr.body ?? {}) as Record<string, unknown>;
      const hash = body.creation_transaction_hash ?? body.creation_tx_hash;
      if (addr.status === 200 && typeof hash === 'string') {
        const tx = await this.fetcher(`${this.opts.apiV2}/transactions/${hash}`, this.opts.timeoutMs);
        const ts = (tx.body as Record<string, unknown> | null)?.timestamp;
        const ms = typeof ts === 'string' ? Date.parse(ts) : NaN;
        if (tx.status !== 200 || Number.isNaN(ms)) return null;
        createdAt = Math.floor(ms / 1000);
      } else if (addr.status !== 200 && addr.status !== 404) {
        return null;
      }
    } catch {
      return null;
    }
    this.db
      .prepare('INSERT OR REPLACE INTO contract_created (address, created_at, fetched_at) VALUES (?, ?, ?)')
      .run(key, createdAt, this.now());
    return createdAt;
  }

  /**
   * Largest holders of an ERC-20 token by the explorer's index (its latest view, not a pinned block), first
   * page only. Null when the explorer cannot be reached; not cached here (the token report is).
   */
  async holders(token: string): Promise<{ address: string; value: bigint }[] | null> {
    try {
      const { status, body } = await this.fetcher(`${this.opts.apiV2}/tokens/${token.toLowerCase()}/holders`, this.opts.timeoutMs);
      const items = (body as { items?: unknown } | null)?.items;
      if (status !== 200 || !Array.isArray(items)) return null;
      return items.flatMap((i: { address?: { hash?: unknown }; value?: unknown }) =>
        typeof i?.address?.hash === 'string' && typeof i.value === 'string' && /^[0-9]+$/.test(i.value)
          ? [{ address: i.address.hash.toLowerCase(), value: BigInt(i.value) }]
          : [],
      );
    } catch {
      return null;
    }
  }
}

function fromRow(row: Row): ContractInfo {
  return { verified: row.verified === 1, name: row.name, abi: row.abi ? (JSON.parse(row.abi) as Abi) : null };
}

function parse(body: Record<string, unknown>): ContractInfo {
  const verified = body.is_verified === true || body.is_fully_verified === true;
  const abi = Array.isArray(body.abi) ? (body.abi as Abi) : null;
  const name = typeof body.name === 'string' ? body.name : null;
  return { verified: verified && abi !== null, name, abi: verified ? abi : null };
}
