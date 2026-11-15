// "If QIE moves X%" for the /lend slider, computed in the browser (PRD 4.9): values in markets whose
// underlying is WQIE scale with the QIE price, every other value stays where it is.
import type { Level, LendScenario } from './api';

export function healthIfQieMoves(s: LendScenario, pct: number): number | null {
  const f = 1 + pct / 100;
  const borrowed = s.borrowOther + s.borrowQie * f;
  return borrowed > 0 ? (s.collateralOther + s.collateralQie * f) / borrowed : null;
}

/** Tone for a health value: under 1 can be liquidated; under the alert line is a caution. */
export function healthTone(health: number | null, alertBelow: number): Level | 'ok' {
  if (health === null) return 'ok';
  if (health < 1) return 'danger';
  return health < alertBelow ? 'caution' : 'ok';
}
