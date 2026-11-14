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
