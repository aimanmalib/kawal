// The pure part of scripts/measure-milestones.ts: 90-day targets from one /v1/stats answer. A target is the
// measured value times `multiplier`, rounded up to `roundTo`; a value still at zero takes the item's `minimum`.
export interface MilestoneItem {
  id: string;
  label: string;
  /** Dotted path into the /v1/stats answer, or several whose values are added. */
  source: string | string[];
  minimum: number;
}

export interface MilestoneSettings {
  multiplier: number;
  roundTo: number;
  items: MilestoneItem[];
}

export interface MilestoneRow {
  id: string;
  label: string;
  /** null when /v1/stats does not have the value (for example swaps before the router is on mainnet). */
  measured: number | null;
  target: number;
  fromMinimum: boolean;
}

function valueAt(stats: unknown, path: string): number | null {
  let at: unknown = stats;
  for (const key of path.split('.')) {
    if (at === null || typeof at !== 'object') return null;
    at = (at as Record<string, unknown>)[key];
  }
  if (at === undefined && path.startsWith('counters.')) return 0; // a counter nobody has bumped yet
  return typeof at === 'number' && Number.isFinite(at) && at >= 0 ? at : null;
}

export function measuredValue(stats: unknown, source: string | string[]): number | null {
  let sum = 0;
  for (const path of Array.isArray(source) ? source : [source]) {
    const v = valueAt(stats, path);
    if (v === null) return null;
    sum += v;
  }
  return sum;
}

export function milestoneTargets(stats: unknown, s: MilestoneSettings): MilestoneRow[] {
  return s.items.map((item) => {
    const measured = measuredValue(stats, item.source);
    const scaled = measured === null ? 0 : Math.ceil((measured * s.multiplier) / s.roundTo) * s.roundTo;
    const fromMinimum = scaled < item.minimum;
    return { id: item.id, label: item.label, measured, target: fromMinimum ? item.minimum : scaled, fromMinimum };
  });
}
