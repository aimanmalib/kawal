import { describe, expect, it } from 'vitest';
import { installGuard } from '../src/guard.js';
import type { Eip1193Provider } from '../src/wrap.js';

type Win = EventTarget & Record<string, unknown>;

function provider(name: string): Eip1193Provider & { name: string } {
  return { name, request: async () => name };
}

/** A wrapper that marks what it wrapped, so a test can see which object the page got. */
function marking() {
  const wrapped: string[] = [];
  const wrap = (p: Eip1193Provider) => {
    const name = (p as unknown as { name: string }).name;
    wrapped.push(name);
    return { wrapped: name, request: p.request } as unknown as Eip1193Provider;
  };
  return { wrapped, wrap };
}

const announceDetail = (p: Eip1193Provider, rdns: string) => ({ info: { uuid: rdns, name: rdns, icon: '', rdns }, provider: p });

describe('installGuard', () => {
  it('wraps a wallet already on window.ethereum and one that QIE Wallet assigns to window.qie later', () => {
    const win = new EventTarget() as Win;
    const early = provider('early');
    win.ethereum = early;
    const m = marking();
    const handle = installGuard(win as unknown as Window, { wrap: m.wrap });
    expect((win.ethereum as { wrapped: string }).wrapped).toBe('early');
    expect(win.qie).toBeUndefined();

    const qie = provider('qie');
    win.qie = qie;
    win.ethereum ||= qie; // what QIE Wallet does: keep an existing window.ethereum
    expect((win.qie as { wrapped: string }).wrapped).toBe('qie');
    expect((win.ethereum as { wrapped: string }).wrapped).toBe('early');
    expect(win.ethereum).toBe(win.ethereum); // one wrapper per provider, however often it is read
    expect(m.wrapped).toEqual(['early', 'qie']);
    expect(handle.wrapped()).toBe(2);
    expect(handle.skipped).toEqual([]);
  });

  it('sends an EIP-6963 announcement again with the wrapped provider, and the page never sees the raw one', () => {
    const win = new EventTarget() as Win;
    const m = marking();
    installGuard(win as unknown as Window, { wrap: m.wrap });
    const seen: unknown[] = [];
    win.addEventListener('eip6963:announceProvider', (e) => seen.push((e as CustomEvent).detail));
    const qie = provider('qie');
    win.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze(announceDetail(qie, 'me.qiewallet')) }));
    win.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze(announceDetail(qie, 'me.qiewallet')) }));
    expect(seen).toHaveLength(2);
    for (const d of seen as { info: { rdns: string }; provider: { wrapped: string } }[]) {
      expect(d.info.rdns).toBe('me.qiewallet');
      expect(d.provider.wrapped).toBe('qie');
    }
    expect((seen[0] as { provider: unknown }).provider).toBe((seen[1] as { provider: unknown }).provider);
    expect(m.wrapped).toEqual(['qie']);
  });

  it('gives the same wrapper to a wallet found through window.ethereum and through EIP-6963', () => {
    const win = new EventTarget() as Win;
    const m = marking();
    installGuard(win as unknown as Window, { wrap: m.wrap });
    const qie = provider('qie');
    win.ethereum = qie;
    let announced: unknown;
    win.addEventListener('eip6963:announceProvider', (e) => (announced = (e as CustomEvent).detail.provider));
    win.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: announceDetail(qie, 'me.qiewallet') }));
    expect(announced).toBe(win.ethereum);
    expect(m.wrapped).toEqual(['qie']);
  });

  it('leaves a locked window.ethereum alone and says so, and ignores what is not a provider', () => {
    const win = new EventTarget() as Win;
    const locked = provider('locked');
    Object.defineProperty(win, 'ethereum', { value: locked, configurable: false, writable: false });
    const m = marking();
    const handle = installGuard(win as unknown as Window, { wrap: m.wrap });
    expect(handle.skipped).toEqual(['ethereum']);
    expect(win.ethereum).toBe(locked);
    win.qie = { not: 'a provider' };
    expect(win.qie).toEqual({ not: 'a provider' });
    expect(m.wrapped).toEqual([]);
  });

  it('keeps a wallet’s own accessor underneath', () => {
    const win = new EventTarget() as Win;
    let inner: unknown = provider('first');
    Object.defineProperty(win, 'ethereum', { configurable: true, get: () => inner, set: (v) => (inner = v) });
    const m = marking();
    installGuard(win as unknown as Window, { wrap: m.wrap });
    expect((win.ethereum as { wrapped: string }).wrapped).toBe('first');
    inner = provider('swapped');
    expect((win.ethereum as { wrapped: string }).wrapped).toBe('swapped');
    win.ethereum = provider('set');
    expect((inner as { name: string }).name).toBe('set');
  });

  it('wraps with the real preview by default: eth_sendTransaction on QIE waits for the decision', async () => {
    const win = new EventTarget() as Win;
    const calls: string[] = [];
    win.ethereum = {
      async request({ method }: { method: string }) {
        calls.push(method);
        if (method === 'eth_chainId') return '0x7c6';
        return '0xhash';
      },
    };
    const decisions: string[] = [];
    installGuard(win as unknown as Window, {
      wrapOptions: {
        kawal: { simulate: async () => ({ ok: true }) } as never,
        onPreview: (o) => {
          decisions.push(o.kind);
          return false;
        },
      },
    });
    const eth = win.ethereum as Eip1193Provider;
    await expect(eth.request({ method: 'eth_sendTransaction', params: [{ from: '0x' + '1'.repeat(40), to: '0x' + '2'.repeat(40) }] })).rejects.toMatchObject({ code: 4001 });
    expect(decisions).toEqual(['preview']);
    expect(calls).toEqual(['eth_chainId']);
  });
});
