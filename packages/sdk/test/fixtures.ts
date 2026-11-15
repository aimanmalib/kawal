// A frozen preview answer in the shape the API returns (values invented for the test, not chain data).
import type { Preview } from '../src/types.js';

export const FROM = '0x00000000000000000000000000000000000000a1';
export const TOKEN = '0x00000000000000000000000000000000000000b2';
export const SPENDER = '0x00000000000000000000000000000000000000c3';

export function preview(over: Partial<Preview> = {}): Preview {
  return {
    mode: 'fork',
    chainId: 1990,
    block: 100,
    from: FROM,
    to: TOKEN,
    success: true,
    revertReason: null,
    native: [{ address: FROM, delta: '-1500000000000000000' }],
    tokens: [{ token: TOKEN, symbol: 'TKN', decimals: 6, delta: '2500000' }],
    approvals: [{ token: TOKEN, spender: SPENDER, unlimited: true, approved: true }],
    warnings: [{ id: 'R01', level: 'danger', subject: SPENDER, title: 'Unlimited approval', detail: 'Spender can take every token.' }],
    ...over,
  };
}
