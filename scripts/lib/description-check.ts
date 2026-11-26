// Pure part of scripts/check-description.ts: the submission texts against docs/MEASURED.md.
// 1. Every number in the Description (hex addresses and hashes aside) must appear somewhere in MEASURED.md.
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
 * Daily attestations from the measure-attestations line "UTC days with attestations (…): 2026-11-25 (20), …".
 * Returns [tokens a day, day of month] for "N tokens a day since D Nov": the count of day D when every measured
 * day from D on has that same count, NaN when they differ or day D has none.
 */
export function dailyAttestations(measured: string, sinceDay: number): number[] | null {
  const m = measured.match(/UTC days with attestations[^:\n]*: ([^\n]+)/);
  if (!m) return null;
  const days = [...(m[1] ?? '').matchAll(/\d{4}-11-(\d{2}) \((\d+)\)/g)].map((d) => ({ day: Number(d[1]), count: Number(d[2]) }));
  const from = days.findIndex((d) => d.day === sinceDay);
  if (from < 0) return [NaN, sinceDay];
  const counts = new Set(days.slice(from).map((d) => d.count));
  return [counts.size === 1 ? (days[from]?.count ?? NaN) : NaN, sinceDay];
}

export const CLAIMS: Claim[] = [
  {
    name: 'router calls',
    description: /router has taken (\d+) calls: (\d+) went through and (\d+) were refused/,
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
    name: 'tokens attested a day',
    description: /verdicts to KawalAttest, (\d+) tokens a day since (\d+) Nov/,
    held: (measured, said) => dailyAttestations(measured, said[1] ?? NaN),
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
  /\b\d+\s+(?:token\s+)?(?:verdicts|attestations|atestasi)\b|\bverdicts\s+of\s+\d+\s+[\w\s]{0,20}?tokens\b|\b\d+\s+Qiedex\s+tokens\b/gi;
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

export function problems(hantar: string, measured: string): string[] {
  const out: string[] = [];
  const description = descriptionOf(hantar);
  const known = new Set(numbersIn(measured).map(Number));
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
  out.push(...undatedCounts('Description', description));
  return out;
}
