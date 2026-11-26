// "Read it on chain": the calldata for KawalAttest.latest(), the decoder against an answer recorded from mainnet,
// the matches / differs / none rule, and the JSON-RPC call (fetch stubbed; no network in the default suite).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import limits from '../../../config/limits.json';
import mainnet from '../../../config/mainnet.json';
import { agreement, chainRead, latestCallData, parseLatest, readLatest } from '../src/lib/chainRead';

const rec = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', 'e2e', 'fixtures', 'chain-latest.json'), 'utf8')) as {
  subject: string;
  callData: string;
  result: string;
  decoded: { verdict: number; atBlock: number; reportHash: string };
};
const kawal = { verdict: rec.decoded.verdict, reportBlock: rec.decoded.atBlock, reportHash: rec.decoded.reportHash };

describe('chain read', () => {
  it('reads from the first configured RPC, the attest contract and the attester in config', () => {
    expect(chainRead.rpc).toBe(mainnet.rpc[0]);
    expect(chainRead.contract).toBe(mainnet.kawal.attest);
    expect(chainRead.attester).toBe(mainnet.attesters.kawal);
    const connect = /connect-src([^;]*)/.exec(limits.web.contentSecurityPolicy)?.[1] ?? '';
    expect(connect.trim().split(/\s+/)).toContain(new URL(chainRead.rpc).origin);
  });

  it('encodes latest(attester, token) as the recorded mainnet call did', () => {
    expect(latestCallData(rec.subject)).toBe(rec.callData);
  });

  it('decodes the recorded mainnet answer', () => {
    const c = parseLatest(rec.result);
    expect(c).toMatchObject(rec.decoded);
    expect(c.atTime).toBeGreaterThan(0);
  });

  it('rejects an answer that is not one attestation', () => {
    expect(() => parseLatest('0x')).toThrow();
    expect(() => parseLatest('nonsense')).toThrow();
  });

  it('says matches only when verdict, check block and report hash all agree with Kawal', () => {
    const c = parseLatest(rec.result);
    expect(agreement(c, kawal)).toBe('matches');
    expect(agreement(c, { ...kawal, reportHash: kawal.reportHash.toUpperCase().replace('0X', '0x') })).toBe('matches');
    expect(agreement(c, { ...kawal, verdict: 3 })).toBe('differs');
    expect(agreement(c, { ...kawal, reportBlock: kawal.reportBlock + 1 })).toBe('differs');
    expect(agreement(c, { ...kawal, reportHash: '0x' + '00'.repeat(32) })).toBe('differs');
    expect(agreement(c, null)).toBe('differs');
    const empty = { verdict: 0, atBlock: 0, atTime: 0, reportHash: '0x' + '00'.repeat(32) };
    expect(agreement(empty, null)).toBe('none');
    expect(agreement(empty, kawal)).toBe('differs');
  });

  it('sends one eth_call and surfaces RPC and HTTP errors', async () => {
    let sent: { url: string; body: { method: string; params: [{ to: string; data: string }, string] } } | undefined;
    const ok = (async (url: string, init: RequestInit) => {
      sent = { url, body: JSON.parse(init.body as string) };
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: rec.result }));
    }) as unknown as typeof fetch;
    await expect(readLatest(rec.subject, ok)).resolves.toMatchObject(rec.decoded);
    expect(sent?.url).toBe(mainnet.rpc[0]);
    expect(sent?.body.method).toBe('eth_call');
    expect(sent?.body.params[0]).toEqual({ to: mainnet.kawal.attest, data: rec.callData });
    const rpcError = (async () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'execution reverted' } }))) as unknown as typeof fetch;
    await expect(readLatest(rec.subject, rpcError)).rejects.toThrow('execution reverted');
    const down = (async () => new Response('bad gateway', { status: 502 })) as unknown as typeof fetch;
    await expect(readLatest(rec.subject, down)).rejects.toThrow('HTTP 502');
  });
});
