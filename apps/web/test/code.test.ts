import { describe, expect, it } from 'vitest';
import { kindOf } from '../src/lib/code';

type Call = { method: string; params: unknown[] };
/** A fake RPC: `code` for eth_getCode; decimals()/totalSupply() answer a word, revert, or fail the transport. */
function rpc(code: string, token: 'word' | 'revert' | 'down') {
  const calls: Call[] = [];
  const fetchFn = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Call;
    calls.push(body);
    if (body.method === 'eth_getCode') return new Response(JSON.stringify({ result: code }));
    if (token === 'down') return new Response('bad gateway', { status: 502 });
    if (token === 'revert') return new Response(JSON.stringify({ error: { code: 3, message: 'execution reverted' } }));
    return new Response(JSON.stringify({ result: '0x' + '0'.repeat(62) + '12' }));
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

describe('kindOf', () => {
  it('tells a wallet, a token and another contract apart', async () => {
    const w = rpc('0x', 'word');
    expect(await kindOf('0xabc', w.fetchFn)).toBe('wallet');
    expect(w.calls.map((c) => c.method)).toEqual(['eth_getCode']);
    expect(await kindOf('0xabc', rpc('0x6080', 'word').fetchFn)).toBe('token');
    expect(await kindOf('0xabc', rpc('0x6080', 'revert').fetchFn)).toBe('contract');
  });

  it('says it does not know when the RPC itself fails, so the token check still runs', async () => {
    expect(await kindOf('0xabc', rpc('0x6080', 'down').fetchFn)).toBeNull();
    const down = (async () => new Response('bad gateway', { status: 502 })) as unknown as typeof fetch;
    expect(await kindOf('0xabc', down)).toBeNull();
    const offline = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await kindOf('0xabc', offline)).toBeNull();
    const odd = (async () => new Response(JSON.stringify({ result: 'not hex' }))) as unknown as typeof fetch;
    expect(await kindOf('0xabc', odd)).toBeNull();
  });
});
