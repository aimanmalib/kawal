import { describe, expect, it } from 'vitest';
import { ExplorerAbis, type Fetcher } from '../src/engine/explorer.js';

const ADDR = '0xAbCdEf0000000000000000000000000000000001';
const abi = [{ type: 'function', name: 'ping', inputs: [], outputs: [], stateMutability: 'view' }];

function setup(reply: () => Promise<{ status: number; body: unknown }>) {
  let now = 0;
  const urls: string[] = [];
  const fetcher: Fetcher = (url) => {
    urls.push(url);
    return reply();
  };
  const ex = new ExplorerAbis({ apiV2: 'https://x/api/v2', cacheHours: 24, timeoutMs: 100, dbFile: ':memory:', fetcher, now: () => now });
  return { ex, urls, advance: (ms: number) => (now += ms) };
}

describe('ExplorerAbis', () => {
  it('caches a verified ABI for the configured hours', async () => {
    const { ex, urls, advance } = setup(async () => ({ status: 200, body: { is_verified: true, name: 'Ping', abi } }));
    expect(await ex.get(ADDR)).toEqual({ verified: true, name: 'Ping', abi });
    advance(23 * 3_600_000);
    await ex.get(ADDR.toLowerCase());
    expect(urls).toEqual([`https://x/api/v2/smart-contracts/${ADDR.toLowerCase()}`]);
    advance(2 * 3_600_000);
    await ex.get(ADDR);
    expect(urls).toHaveLength(2);
  });

  it('caches "not verified" too, and ignores an ABI the explorer only guessed', async () => {
    const { ex, urls } = setup(async () => ({ status: 200, body: { is_verified: false, abi } }));
    expect(await ex.get(ADDR)).toEqual({ verified: false, name: null, abi: null });
    await ex.get(ADDR);
    expect(urls).toHaveLength(1);
  });

  it('treats 404 as unverified and an unreachable explorer as unknown (not cached)', async () => {
    const notFound = setup(async () => ({ status: 404, body: null }));
    expect(await notFound.ex.get(ADDR)).toEqual({ verified: false, name: null, abi: null });
    const down = setup(async () => {
      throw new Error('ECONNREFUSED');
    });
    expect(await down.ex.get(ADDR)).toBeNull();
    expect(await down.ex.get(ADDR)).toBeNull();
    expect(down.urls).toHaveLength(2);
  });
});
