import { describe, expect, it } from 'vitest';
import { rejectReason } from '../src/engine/simulate.js';

describe('rejectReason', () => {
  it('tells a sender with no QIE for gas how to see what the transaction would do', () => {
    const r = rejectReason('eth_sendTransaction: Insufficient funds for gas * price + value', false);
    expect(r).toMatch(/no QIE to pay for gas/);
    expect(r).toMatch(/assumeFunded/);
  });

  it('keeps the node reason when funds were assumed or the refusal is something else', () => {
    expect(rejectReason('eth_sendTransaction: Insufficient funds for gas * price + value', true)).toBe('Insufficient funds for gas * price + value');
    expect(rejectReason('eth_sendTransaction: nonce too low', false)).toBe('nonce too low');
  });
});
