// The pure part of scripts/measure-milestones.ts: targets from a frozen /v1/stats answer.
import { describe, expect, it } from 'vitest';
import { measuredValue, milestoneTargets, type MilestoneSettings } from '../../../scripts/lib/milestones.ts';

const settings: MilestoneSettings = {
  multiplier: 5,
  roundTo: 10,
  items: [
    { id: 'wallets', label: 'w', source: 'swaps.wallets', minimum: 10 },
    { id: 'checks', label: 'c', source: ['counters.previews', 'counters.tokenChecks'], minimum: 100 },
    { id: 'sdk', label: 's', source: 'counters.sdkDownloads', minimum: 10 },
  ],
};
const stats = { counters: { previews: 61, tokenChecks: 3, sdkDownloads: 2 }, swaps: { wallets: 0, swaps: 0 } };

describe('milestone targets', () => {
  it('scales by the multiplier and rounds up to roundTo', () => {
    const [, checks] = milestoneTargets(stats, settings);
    expect(checks).toMatchObject({ measured: 64, target: 320, fromMinimum: false });
  });

  it('uses the minimum when the scaled value is below it, and says so', () => {
    const [wallets, , sdk] = milestoneTargets(stats, settings);
    expect(wallets).toMatchObject({ measured: 0, target: 10, fromMinimum: true });
    expect(sdk).toMatchObject({ measured: 2, target: 10, fromMinimum: false });
  });

  it('treats a counter not bumped yet as zero, but a missing swaps block as unknown', () => {
    expect(measuredValue({ counters: {} }, 'counters.previews')).toBe(0);
    expect(measuredValue({ counters: {}, swaps: null }, 'swaps.wallets')).toBeNull();
    const [wallets] = milestoneTargets({ counters: {}, swaps: null }, settings);
    expect(wallets).toMatchObject({ measured: null, target: 10, fromMinimum: true });
  });

  it('rejects values that are not counts', () => {
    expect(measuredValue({ counters: { previews: -1 } }, 'counters.previews')).toBeNull();
    expect(measuredValue({ counters: { previews: '5' } }, 'counters.previews')).toBeNull();
  });

  it('reads every source in the shipped settings from a /v1/stats shaped answer', async () => {
    const { readJson } = await import('../../../scripts/lib/measured.ts');
    const shipped = readJson<{ milestones: MilestoneSettings }>('config', 'measure.json').milestones;
    const shaped = { counters: { previews: 1, tokenChecks: 1, sdkDownloads: 1 }, swaps: { swaps: 1, wallets: 1 } };
    for (const row of milestoneTargets(shaped, shipped)) expect(row.measured, row.id).not.toBeNull();
  });
});
