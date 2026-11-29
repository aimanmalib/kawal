import { describe, expect, it, vi } from 'vitest';
import type { Kawal } from '../src/client.js';
import { KawalError } from '../src/client.js';
import { PreviewRejectedError, wrapProvider, type PreviewOutcome } from '../src/wrap.js';
import { FROM, TOKEN, preview } from './fixtures.js';

function wallet(chainId = '0x7c6') {
  const calls: string[] = [];
  const provider = {
    tag: 'injected',
    on: vi.fn(),
    async request({ method }: { method: string; params?: unknown }) {
      calls.push(method);
      if (method === 'eth_chainId') return chainId;
      if (method === 'eth_accounts') return [FROM];
      return method === 'eth_sendTransaction' ? '0xhash' : 'other';
    },
  };
  return { provider, calls };
}

const kawalAnswering = (answer: () => Promise<unknown>) => ({ simulate: vi.fn(answer) }) as unknown as Kawal & { simulate: ReturnType<typeof vi.fn> };
const send = { method: 'eth_sendTransaction', params: [{ from: FROM, to: TOKEN, data: '0x' }] };

describe('wrapProvider', () => {
  it('passes other methods and other chains straight through, and keeps the provider’s own members', async () => {
    const { provider, calls } = wallet('0x1');
    const kawal = kawalAnswering(async () => preview());
    const wrapped = wrapProvider(provider, { kawal, onPreview: () => false });
    expect(await wrapped.request({ method: 'eth_blockNumber' })).toBe('other');
    expect(await wrapped.request(send)).toBe('0xhash');
    expect(kawal.simulate).not.toHaveBeenCalled();
    expect(calls).toEqual(['eth_blockNumber', 'eth_chainId', 'eth_sendTransaction']);
    expect(wrapped.tag).toBe('injected');
    wrapped.on('accountsChanged', () => {});
    expect(provider.on).toHaveBeenCalledOnce();
  });

  it('shows the preview and sends only when the user continues', async () => {
    const { provider, calls } = wallet();
    const seen: PreviewOutcome[] = [];
    const wrapped = wrapProvider(provider, { kawal: kawalAnswering(async () => preview()), onPreview: (o) => (seen.push(o), true) });
    expect(await wrapped.request(send)).toBe('0xhash');
    expect(seen[0]).toMatchObject({ kind: 'preview', preview: { block: 100 } });
    expect(calls).toContain('eth_sendTransaction');
  });

  it('throws EIP-1193 4001 and never reaches the wallet when the user cancels', async () => {
    const { provider, calls } = wallet();
    const wrapped = wrapProvider(provider, { kawal: kawalAnswering(async () => preview()), onPreview: () => false });
    await expect(wrapped.request(send)).rejects.toMatchObject({ code: 4001 });
    expect(calls).not.toContain('eth_sendTransaction');
  });

  it('fills a missing sender from eth_accounts', async () => {
    const { provider } = wallet();
    const kawal = kawalAnswering(async () => preview());
    await wrapProvider(provider, { kawal, onPreview: () => true }).request({ method: 'eth_sendTransaction', params: [{ to: TOKEN }] });
    expect(kawal.simulate.mock.calls[0]?.[0]).toMatchObject({ from: FROM, to: TOKEN });
  });

  it('fails open by default: an unavailable preview is reported and the transaction continues', async () => {
    const { provider } = wallet();
    const seen: PreviewOutcome[] = [];
    const kawal = kawalAnswering(async () => Promise.reject(new KawalError('no answer', 0, 'timeout')));
    expect(await wrapProvider(provider, { kawal, onPreview: (o) => (seen.push(o), true) }).request(send)).toBe('0xhash');
    expect(seen[0]).toMatchObject({ kind: 'unavailable', reason: 'timeout' });
    // Without a DOM and without onPreview there is nobody to ask: continue.
    expect(await wrapProvider(provider, { kawal }).request(send)).toBe('0xhash');
  });

  it('with failClosed, an unavailable preview stops the transaction', async () => {
    const { provider, calls } = wallet();
    const kawal = kawalAnswering(async () => Promise.reject(new KawalError('down', 503, 'upstream_unavailable')));
    const err = await wrapProvider(provider, { kawal, failClosed: true }).request(send).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PreviewRejectedError);
    expect((err as Error).message).toContain('upstream_unavailable');
    expect(calls).not.toContain('eth_sendTransaction');
  });

  it('passes the request straight to a wallet that cannot say its chain (locked or mid-setup)', async () => {
    const calls: string[] = [];
    const provider = {
      async request({ method }: { method: string; params?: unknown }) {
        calls.push(method);
        if (method === 'eth_chainId') throw Object.assign(new Error('locked'), { code: 4100 });
        return '0xhash';
      },
    };
    const kawal = kawalAnswering(async () => preview());
    const wrapped = wrapProvider(provider, { kawal, onPreview: () => false });
    expect(await wrapped.request(send)).toBe('0xhash');
    expect(kawal.simulate).not.toHaveBeenCalled();
    expect(calls).toEqual(['eth_chainId', 'eth_sendTransaction']);
  });
});
