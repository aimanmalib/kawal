// scripts/check-description.ts: the Description against docs/MEASURED.md, and no daily-growing count without its date.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dailyAttestations, problems, undatedCounts } from '../../../scripts/lib/description-check.ts';

const measured = [
  '- All calls to `KawalRouter` (x): 35; went through: 33; refused: 2',
  '- Swaps sent exactly as quoted: 20',
  '- Delivered equal to the preview: 20 of 20',
  '- Answer time p50: 4.3 s',
  '- Answered with a preview: 50 of 50',
  '- Tests: 532 passed, 0 failed',
  '- Contract tests (forge): 91 passed; offline suites (vitest): 441 passed',
  '- Line coverage of `contracts/src`: 100%',
  '- UTC days with attestations (attestations that day): 2026-11-17 (17), 2026-11-25 (20), 2026-11-26 (20)',
].join('\n');

const description = (attest: string) =>
  [
    '## Description',
    'The router has taken 35 calls: 33 went through and 2 were refused.',
    `20 swaps sent exactly as the site quoted them delivered the previewed amount to the unit. ${attest}`,
    'The median answer took 4.3 s over 50 real mainnet transactions.',
    'Tests: 532 pass on a clean checkout. 91 are contract tests with 100% line coverage. The other 441 cover the rest.',
    '',
    '## LinkedIn',
  ].join('\n');

const DATED =
  "A daily job writes the token board's verdicts to KawalAttest, 20 tokens a day since 25 Nov, so a wallet can read them.";

describe('submission Description check', () => {
  it('passes a Description whose numbers and dated attestation rate match MEASURED', () => {
    expect(problems(description(DATED), measured)).toEqual([]);
  });

  it('refuses the old undated attestation total', () => {
    const found = problems(description('17 token verdicts are attested on KawalAttest.'), measured);
    expect(found.some((p) => p.includes('"17 token verdicts" is a count that grows every day'))).toBe(true);
    expect(found.some((p) => p.startsWith('tokens attested a day: sentence not found'))).toBe(true);
  });

  it('refuses a daily rate MEASURED does not show from that day on', () => {
    expect(dailyAttestations(measured, 25)).toEqual([20, 25]);
    expect(dailyAttestations(measured, 17)?.[0]).toBeNaN();
    expect(dailyAttestations(measured, 24)?.[0]).toBeNaN();
    const found = problems(description(DATED.replace('20 tokens', '17 tokens')), measured);
    expect(found).toContain('tokens attested a day: the Description says 17 / 25, docs/MEASURED.md says 20 / 25');
  });
});

describe('undated daily counts', () => {
  it('flags totals without a date or rate, across wrapped lines, in English and Malay', () => {
    expect(undatedCounts('d', 'and 37 attestations"')).toHaveLength(1);
    expect(undatedCounts('d', 'mengukur masa jawapan, 37 atestasi"')).toHaveLength(1);
    expect(undatedCounts('d', 'and the verdicts of 17 Qiedex\n  tokens are attested on chain.')).toHaveLength(1);
    expect(undatedCounts('d', 'One guarded buy and two refused buys')).toHaveLength(1);
  });

  it('accepts the same totals with a date or rate', () => {
    expect(undatedCounts('d', '20 attestations a day since 25 Nov"')).toEqual([]);
    expect(undatedCounts('d', '20 atestasi sehari sejak 25 Nov"')).toEqual([]);
    expect(undatedCounts('d', '57 attestations since\n  17 Nov.')).toEqual([]);
  });

  it('holds for the committed presentation and deck source', () => {
    for (const f of ['docs/hantar/PRESENTATION.md', 'deck/kandungan.json', 'deck/kandungan.ms.json']) {
      expect(undatedCounts(f, readFileSync(new URL(`../../../${f}`, import.meta.url), 'utf8'))).toEqual([]);
    }
  });
});
