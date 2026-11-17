import { describe, expect, it } from 'vitest';
import { deliveredFromReceipt, parseQie, quoteIsStale, tokenAmount } from '../src/lib/swap';

const ROUTER = '0x00000000000000000000000000000000000a11ce';
const word = (n: bigint | number) => BigInt(n).toString(16).padStart(64, '0');

describe('parseQie', () => {
  it('reads whole and fractional QIE as wei', () => {
    expect(parseQie('1')).toBe(10n ** 18n);
    expect(parseQie(' 0.5 ')).toBe(5n * 10n ** 17n);
    expect(parseQie('0.000000000000000001')).toBe(1n);
  });
  it('refuses zero, signs, exponents, commas and more than 18 decimals', () => {
    for (const bad of ['0', '0.0', '-1', '1e3', '1,5', '', '.5', '0.0000000000000000001']) expect(parseQie(bad)).toBeNull();
  });
});

describe('deliveredFromReceipt', () => {
  const guarded = { address: ROUTER.toUpperCase().replace('0X', '0x'), topics: ['0xsig', '0xuser', '0xin', '0xout'], data: '0x' + word(0xbeef) + word(10n ** 18n) + word(146536) + word(0).repeat(4) };
  it('reads `delivered` from the router GuardedSwap log', () => {
    const transfer = { address: '0x3f43da82ec9a4f5285f10faf1f26eca7319e5da5', topics: ['0xt', '0xa', '0xb'], data: '0x' + word(146536) };
    expect(deliveredFromReceipt({ status: '0x1', logs: [transfer, guarded] }, ROUTER)).toBe(146536n);
  });
  it('is null without that log', () => {
    expect(deliveredFromReceipt({ status: '0x0', logs: [] }, ROUTER)).toBeNull();
    expect(deliveredFromReceipt({ status: '0x1', logs: [{ ...guarded, address: '0x0000000000000000000000000000000000000001' }] }, ROUTER)).toBeNull();
  });
});

describe('quoteIsStale', () => {
  it('flags a quote more than the allowed blocks behind', () => {
    expect(quoteIsStale(100, 105, 5)).toBeNull();
    expect(quoteIsStale(100, 106, 5)).toBe(6);
  });
});

describe('tokenAmount', () => {
  const qusdc = { symbol: 'QUSDC', decimals: 6 };
  it('formats with decimals and symbol when the token is known', () => {
    expect(tokenAmount('6130', qusdc, 'base units')).toBe('0.00613 QUSDC');
    expect(tokenAmount(64n, qusdc, 'base units', true)).toBe('+0.000064 QUSDC');
  });
  it('labels the raw integer as base units when the decimals are unknown', () => {
    expect(tokenAmount('753117501639822313200160', null, 'base units')).toBe('753117501639822313200160 base units');
    expect(tokenAmount(5n, null, 'base units', true)).toBe('+5 base units');
    expect(tokenAmount(-5n, null, 'base units', true)).toBe('-5 base units');
  });
});
