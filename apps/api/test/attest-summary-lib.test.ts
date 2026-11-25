// scripts/lib/attest-summary.ts: totals of Attested events for MEASURED (attestations, batches, tokens, days).
import { describe, expect, it } from 'vitest';
import { summarize, summaryLines } from '../../../scripts/lib/attest-summary.ts';

const day = (iso: string) => Date.parse(iso) / 1000;

describe('attestation summary', () => {
  it('counts attestations, transactions, tokens and UTC days', () => {
    const s = summarize([
      { block: 10, tx: '0xA1', subject: '0xAA', time: day('2026-11-17T11:50:00Z') },
      { block: 10, tx: '0xa1', subject: '0xbb', time: day('2026-11-17T11:50:00Z') },
      { block: 50, tx: '0xb2', subject: '0xaa', time: day('2026-11-25T23:59:59Z') },
      { block: 60, tx: '0xc3', subject: '0xcc', time: day('2026-11-26T00:00:00Z') },
    ]);
    expect(s).toEqual({
      count: 4,
      batches: 3,
      tokens: 3,
      days: [
        { day: '2026-11-17', count: 2 },
        { day: '2026-11-25', count: 1 },
        { day: '2026-11-26', count: 1 },
      ],
      last: { block: 60, tx: '0xc3' },
    });
    expect(summaryLines(s, '0xatt', '0xwho', 70)[1]).toBe('- UTC days with attestations (attestations that day): 2026-11-17 (2), 2026-11-25 (1), 2026-11-26 (1)');
  });

  it('says none when nothing was attested', () => {
    const s = summarize([]);
    expect(s.last).toBeNull();
    expect(summaryLines(s, '0xatt', '0xwho', 70)).toContain('- Latest attestation: none');
  });
});
