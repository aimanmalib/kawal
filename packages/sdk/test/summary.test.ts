import { describe, expect, it } from 'vitest';
import en from '../src/i18n/en.json' with { type: 'json' };
import ms from '../src/i18n/ms.json' with { type: 'json' };
import { translator } from '../src/i18n/index.js';
import { summarize } from '../src/summary.js';
import { preview } from './fixtures.js';

describe('summarize', () => {
  it('lists the sender’s balance changes, approvals and warnings as plain text', () => {
    const s = summarize(preview(), translator('en'));
    expect(s.failed).toBe(false);
    expect(s.headline).toContain('block 100');
    expect(s.changes).toEqual([
      { text: '−1.5 QIE', tone: 'out', amount: true },
      { text: '+2.5 TKN', tone: 'in', amount: true },
      { text: 'Unlimited approval of 0x0000…00b2 to 0x0000…00c3', tone: 'out', amount: false },
    ]);
    expect(s.warnings).toEqual([{ level: 'danger', label: 'Danger', title: 'Unlimited approval', detail: 'Spender can take every token.' }]);
  });

  it('reports a revert with its reason, in Malay when asked', () => {
    const s = summarize(preview({ success: false, revertReason: 'MinOut', warnings: [] }), translator('ms-MY'));
    expect(s.failed).toBe(true);
    expect(s.headline).toBe('Pratonton pada blok 100: transaksi ini akan gagal (MinOut).');
  });

  it('keeps raw units when a token has no decimals', () => {
    const s = summarize(preview({ native: [], approvals: [], tokens: [{ token: '0x00000000000000000000000000000000000000d4', symbol: null, decimals: null, delta: '-7' }] }), translator());
    expect(s.changes).toEqual([{ text: '−7 0x0000…00d4', tone: 'out', amount: true }]);
  });

  it('names the token and the spender from the answer’s names map, and shortens the rest', () => {
    const s = summarize(
      preview({
        native: [],
        tokens: [],
        approvals: [
          { token: '0x00000000000000000000000000000000000000B2', spender: '0x00000000000000000000000000000000000000c3', unlimited: true, approved: true },
          { token: '0x00000000000000000000000000000000000000d4', spender: '0x00000000000000000000000000000000000000e5', unlimited: false, approved: true },
        ],
        names: { '0x00000000000000000000000000000000000000b2': 'QUSDC', '0x00000000000000000000000000000000000000c3': 'QIEDEX router', '0x00000000000000000000000000000000000000e5': 42 },
      }),
      translator('en'),
    );
    expect(s.changes.map((c) => c.text)).toEqual(['Unlimited approval of QUSDC to QIEDEX router', 'Approval of 0x0000…00d4 to 0x0000…00e5']);
  });

  it('has the same message keys in English and Malay', () => {
    expect(Object.keys(ms).sort()).toEqual(Object.keys(en).sort());
  });
});
