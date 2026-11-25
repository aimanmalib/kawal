#!/usr/bin/env node
// Fails when the submission Description quotes a number that docs/MEASURED.md does not hold.
// 1. Every number in the Description (hex addresses and hashes aside) must appear somewhere in MEASURED.md.
// 2. Each measured claim must equal the value on its own MEASURED.md line, so a number cannot pass
//    only because the same digits appear elsewhere.
// Usage: node scripts/check-description.mjs [HANTAR.md] [MEASURED.md]
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const hantarPath = resolve(
  process.argv[2] ?? join(root, "docs/hantar/HANTAR.md"),
);
const measuredPath = resolve(process.argv[3] ?? join(root, "docs/MEASURED.md"));

// Each claim: the sentence in the Description and the MEASURED.md line it quotes, capture group for capture group.
const CLAIMS = [
  {
    name: "router calls",
    description:
      /router has taken (\d+) calls: (\d+) went through and (\d+) were refused/,
    measured:
      /All calls to `KawalRouter`[^:\n]*: (\d+); went through: (\d+); refused: (\d+)/,
  },
  {
    name: "swaps sent as quoted",
    description: /(\d+) swaps sent exactly as the site quoted them/,
    measured: /Swaps sent exactly as quoted: (\d+)/,
  },
  {
    name: "swaps delivered equal to the preview",
    description:
      /(\d+) swaps sent exactly as the site quoted them delivered the previewed amount/,
    measured: /Delivered equal to the preview: (\d+) of/,
  },
  {
    name: "attested verdicts",
    description: /(\d+) token verdicts are attested/,
    measured: /verdicts attested to `KawalAttest`[^:\n]*: (\d+),/,
  },
  {
    name: "preview answer time",
    description: /median answer took ([\d.]+) s over (\d+) /,
    measured:
      /Answer time p50: ([\d.]+) s[^\n]*\n[\s\S]*?Answered with a preview: (\d+) of/,
  },
  {
    name: "tests",
    description:
      /Tests: (\d+) pass[^\n]*?(\d+) are contract tests[^\n]*?other (\d+) /,
    measured:
      /- Tests: (\d+) passed, 0 failed\n- Contract tests \(forge\): (\d+) passed; [^\n]*\(vitest\): (\d+) passed/,
  },
  {
    name: "contract line coverage",
    description: /(\d+(?:\.\d+)?)% line coverage/,
    measured: /Line coverage of `contracts\/src`: (\d+(?:\.\d+)?)%/,
  },
];

export function descriptionOf(hantar) {
  const m = hantar.match(/^## Description\n([\s\S]*?)(?=^## )/m);
  if (!m) throw new Error('no "## Description" section');
  return m[1];
}

const numbersIn = (text) =>
  [
    ...text
      .replace(/0x[0-9a-fA-F]+/g, " ")
      .matchAll(/(?<![\w.])\d+(?:\.\d+)?/g),
  ].map((m) => m[0]);

export function problems(hantar, measured) {
  const out = [];
  const description = descriptionOf(hantar);
  const known = new Set(numbersIn(measured).map(Number));
  for (const n of new Set(numbersIn(description))) {
    if (!known.has(Number(n)))
      out.push(
        `the Description quotes ${n}, which docs/MEASURED.md does not hold`,
      );
  }
  for (const claim of CLAIMS) {
    const d = description.match(claim.description);
    const m = measured.match(claim.measured);
    if (!d)
      out.push(
        `${claim.name}: sentence not found in the Description (reword the check with the text)`,
      );
    if (!m) out.push(`${claim.name}: line not found in docs/MEASURED.md`);
    if (!d || !m) continue;
    const said = d.slice(1).map(Number);
    const held = m.slice(1).map(Number);
    if (said.join() !== held.join()) {
      out.push(
        `${claim.name}: the Description says ${said.join(" / ")}, docs/MEASURED.md says ${held.join(" / ")}`,
      );
    }
  }
  return out;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const found = problems(
    readFileSync(hantarPath, "utf8"),
    readFileSync(measuredPath, "utf8"),
  );
  if (found.length) {
    for (const p of found) process.stderr.write(`FAIL: ${p}\n`);
    process.exit(1);
  }
  process.stdout.write(
    `Description numbers match docs/MEASURED.md (${CLAIMS.length} claims checked)\n`,
  );
}
