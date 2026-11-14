import { describe, expect, it } from 'vitest';
import { ExplorerAbis, type Fetcher } from '../src/engine/explorer.js';

const ADDR = '0xabcdef0000000000000000000000000000000001';
const HASH = `0x${'ab'.repeat(32)}`;

function setup(routes: Record<string, { status: number; body: unknown } | Error>) {
  let now = 0;
  const urls: string[] = [];
  const fetcher: Fetcher = async (url) => {
    urls.push(url);
    const r = routes[url.replace('https://x/api/v2', '')];
    if (r instanceof Error) throw r;
    return r ?? { status: 404, body: null };
  };
  const ex = new ExplorerAbis({ apiV2: 'https://x/api/v2', cacheHours: 24, timeoutMs: 100, dbFile: ':memory:', fetcher, now: () => now });
  return { ex, urls, advance: (ms: number) => (now += ms) };
}

describe('ExplorerAbis.createdAt', () => {
  it('reads the creation transaction time and keeps it without expiry', async () => {
    const { ex, urls, advance } = setup({
      [`/addresses/${ADDR}`]: { status: 200, body: { creation_transaction_hash: HASH } },
      [`/transactions/${HASH}`]: { status: 200, body: { timestamp: '2025-08-04T05:07:35.000000Z' } },
    });
    expect(await ex.createdAt(ADDR.toUpperCase().replace('0X', '0x'))).toBe(Date.UTC(2025, 7, 4, 5, 7, 35) / 1000);
    advance(1000 * 3_600_000);
    await ex.createdAt(ADDR);
    expect(urls).toHaveLength(2);
  });

  it('accepts the newer creation_tx_hash field', async () => {
    const { ex } = setup({
      [`/addresses/${ADDR}`]: { status: 200, body: { creation_tx_hash: HASH } },
      [`/transactions/${HASH}`]: { status: 200, body: { timestamp: '2026-11-14T00:00:00Z' } },
    });
    expect(await ex.createdAt(ADDR)).toBe(Date.UTC(2026, 10, 14) / 1000);
  });

  it('caches "unknown" for the cache window only; an unreachable explorer is not cached', async () => {
    const known = setup({ [`/addresses/${ADDR}`]: { status: 200, body: {} } });
    expect(await known.ex.createdAt(ADDR)).toBeNull();
    await known.ex.createdAt(ADDR);
    expect(known.urls).toHaveLength(1);
    known.advance(25 * 3_600_000);
    await known.ex.createdAt(ADDR);
    expect(known.urls).toHaveLength(2);

    const down = setup({ [`/addresses/${ADDR}`]: new Error('offline') });
    expect(await down.ex.createdAt(ADDR)).toBeNull();
    await down.ex.createdAt(ADDR);
    expect(down.urls).toHaveLength(2);

    const badTx = setup({ [`/addresses/${ADDR}`]: { status: 200, body: { creation_transaction_hash: HASH } }, [`/transactions/${HASH}`]: { status: 502, body: null } });
    expect(await badTx.ex.createdAt(ADDR)).toBeNull();
    await badTx.ex.createdAt(ADDR);
    expect(badTx.urls).toHaveLength(4);
  });
});
