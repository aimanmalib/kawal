// Pure part of scripts/check-description.ts: the submission texts against docs/MEASURED.md.
// 1. Every number in the Description (hex addresses and hashes aside) must appear somewhere in MEASURED.md, or be a
//    planned price of config/pricing.json; a "Planned prices" sentence must quote the paid plans' prices in file order.
// 2. Each measured claim must equal the value on its own MEASURED.md line, so a number cannot pass
//    only because the same digits appear elsewhere.
// 3. A count that grows every day (attestations, attested verdicts, attested tokens) must carry its date or its rate
//    ("since 25 Nov", "a day", "daily"): an undated total is stale the next morning. Checked in the Description,
//    the presentation and the deck source.

type Claim = {
  name: string;
  description: RegExp;
  /** What MEASURED.md holds for this claim, in the order of the Description's capture groups; null = line not found. */
  held: (measured: string, said: number[]) => number[] | null;
};

const line =
  (re: RegExp) =>
  (measured: string): number[] | null => {
    const m = measured.match(re);
    return m ? m.slice(1).map(Number) : null;
  };

/**
 * "every day since D Nov" against the measure-attestations lines: [D] when every UTC day from D Nov up to the day the
 * section was generated has attestations, [NaN] when one is missing. The generation day itself may still be missing
 * when it was generated before 02:00 UTC (the daily job runs at 01:20 UTC). null = a line not found.
 */
export function attestedEveryDay(measured: string, sinceDay: number): number[] | null {
  const list = measured.match(/UTC days with attestations[^:\n]*: ([^\n]+)/);
  const at = measured.match(/measure-attestations\.ts` on (\d{4})-(\d{2})-(\d{2}) (\d{2}):\d{2} UTC/);
  if (!list || !at) return null;
  const have = new Set([...(list[1] ?? '').matchAll(/(\d{4}-\d{2}-\d{2}) \(\d+\)/g)].map((d) => d[1]));
  const [year, month, day, hour] = at.slice(1).map(Number) as [number, number, number, number];
  const end = Date.UTC(year, month - 1, day);
  const start = Date.UTC(year, 10, sinceDay);
  if (!Number.isInteger(sinceDay) || start > end) return [NaN];
  for (let t = start; t <= end; t += 86_400_000) {
    const iso = new Date(t).toISOString().slice(0, 10);
    if (!have.has(iso) && !(t === end && hour < 2)) return [NaN];
  }
  return [sinceDay];
}

export const CLAIMS: Claim[] = [
  {
    name: 'router calls',
    description: /router ha[sd] taken (\d+) calls: (\d+) went through and (\d+) were refused/,
    held: line(/All calls to `KawalRouter`[^:\n]*: (\d+); went through: (\d+); refused: (\d+)/),
  },
  {
    name: 'swaps sent as quoted',
    description: /(\d+) swaps sent exactly as the site quoted them/,
    held: line(/Swaps sent exactly as quoted: (\d+)/),
  },
  {
    name: 'swaps delivered equal to the preview',
    description: /(\d+) swaps sent exactly as the site quoted them delivered the previewed amount/,
    held: line(/Delivered equal to the preview: (\d+) of/),
  },
  {
    name: 'attested every day',
    description: /verdicts to KawalAttest every day since (\d+) Nov/,
    held: (measured, said) => attestedEveryDay(measured, said[0] ?? NaN),
  },
  {
    name: 'preview answer time',
    description: /median answer took ([\d.]+) s over (\d+) /,
    held: line(/Answer time p50: ([\d.]+) s[^\n]*\n[\s\S]*?Answered with a preview: (\d+) of/),
  },
  {
    name: 'tests',
    description: /Tests: (\d+) pass[^\n]*?(\d+) are contract tests[^\n]*?other (\d+) /,
    held: line(/- Tests: (\d+) passed, 0 failed\n- Contract tests \(forge\): (\d+) passed; [^\n]*\(vitest\): (\d+) passed/),
  },
  {
    name: 'preview accuracy on outside swaps',
    description: /previews matched (\d+) of the (\d+) most recent QIE Dex swaps by other wallets to the unit/,
    held: line(/Matched to the unit on every token: (\d+) of (\d+)/),
  },
  {
    name: 'contract line coverage',
    description: /(\d+(?:\.\d+)?)% line coverage/,
    held: line(/Line coverage of `contracts\/src`: (\d+(?:\.\d+)?)%/),
  },
];

export function descriptionOf(hantar: string): string {
  const m = hantar.match(/^## Description\n([\s\S]*?)(?=^## )/m);
  if (!m) throw new Error('no "## Description" section');
  return m[1] ?? '';
}

const numbersIn = (text: string): string[] =>
  [...text.replace(/0x[0-9a-fA-F]+/g, ' ').matchAll(/(?<![\w.])\d+(?:\.\d+)?/g)].map((m) => m[0]);

/** A total that grows daily: N attestations / N (token) verdicts / N atestasi / verdicts of N … tokens. */
const GROWING =
  /\b\d+\s+(?:token\s+)?(?:verdicts|attestations|atestasi)\b|\bverdicts\s+of\s+\d+\s+[\w\s]{0,20}?tokens\b|\b\d+\s+(?:Qiedex|QIE\s+Dex)\s+tokens\b/gi;
/** What dates or rates such a total, later in the same sentence (wrapped lines count as one). */
const DATED = /\bsince\s+\d{1,2}\s+\w{3}|\ba\s+day\b|\bdaily\b|\bsejak\s+\d{1,2}\s+\w{3}|\bsehari\b|\bsetiap\s+hari\b/i;
/** Wording of the old claims the guarded-swap record no longer supports. */
const RETIRED = /\bOne guarded buy\b/i;

/** Undated growing counts and retired wording in one text, as "file: phrase". */
export function undatedCounts(file: string, text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(GROWING)) {
    const rest = text.slice(m.index + m[0].length).split(/\.\s|"|\n\s*\n/)[0] ?? '';
    if (!DATED.test(rest)) out.push(`${file}: "${m[0]}" is a count that grows every day; give its date or rate`);
  }
  const r = text.match(RETIRED);
  if (r) out.push(`${file}: "${r[0]}" is retired wording; quote the router counts from docs/MEASURED.md`);
  return out;
}

/** Paid plans of config/pricing.json (decision 0060), in file order. */
export type PricePlan = { id: string; price: number };
const PRICES = /(?:Planned prices|Plans are paid|Plans can be bought)[^.]*?(\d+) a month[^.]*?(\d+) (?:a month )?for /;

export function problems(hantar: string, measured: string, plans: PricePlan[] = []): string[] {
  const out: string[] = [];
  const description = descriptionOf(hantar);
  // Planned prices are config, not measurements: config/pricing.json is the second number source.
  const known = new Set([...numbersIn(measured).map(Number), ...plans.map((p) => p.price)]);
  for (const n of new Set(numbersIn(description))) {
    if (!known.has(Number(n))) out.push(`the Description quotes ${n}, which docs/MEASURED.md does not hold`);
  }
  for (const claim of CLAIMS) {
    const d = description.match(claim.description);
    if (!d) {
      out.push(`${claim.name}: sentence not found in the Description (reword the check with the text)`);
      continue;
    }
    const said = d.slice(1).map(Number);
    const held = claim.held(measured, said);
    if (!held) {
      out.push(`${claim.name}: line not found in docs/MEASURED.md`);
      continue;
    }
    if (said.join() !== held.join()) {
      out.push(`${claim.name}: the Description says ${said.join(' / ')}, docs/MEASURED.md says ${held.join(' / ')}`);
    }
  }
  const priced = description.match(PRICES);
  if (priced) {
    const said = priced.slice(1).map(Number).join(' / ');
    const held = plans.filter((p) => p.price > 0).map((p) => p.price).join(' / ');
    if (said !== held) out.push(`planned prices: the Description says ${said}, config/pricing.json says ${held || 'nothing'}`);
  }
  out.push(...undatedCounts('Description', description));
  return out;
}
