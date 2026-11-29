// Fails when the submission texts quote a number docs/MEASURED.md (or config/pricing.json, for planned prices) does not hold, or a daily-growing count without
// its date (rules in scripts/lib/description-check.ts). Checks the Description of docs/hantar/HANTAR.md, plus
// docs/hantar/PRESENTATION.md and the deck source for undated counts.
// Usage: node scripts/check-description.ts [HANTAR.md] [MEASURED.md]   (Node 22 runs TypeScript directly)
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLAIMS, problems, undatedCounts, type PricePlan } from './lib/description-check.ts';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const hantarPath = resolve(process.argv[2] ?? join(root, 'docs/hantar/HANTAR.md'));
const measuredPath = resolve(process.argv[3] ?? join(root, 'docs/MEASURED.md'));
const OTHERS = ['docs/hantar/PRESENTATION.md', 'deck/kandungan.json', 'deck/kandungan.ms.json'];

const pricing = JSON.parse(readFileSync(join(root, 'config/pricing.json'), 'utf8')) as { plans: PricePlan[] };
const found = problems(readFileSync(hantarPath, 'utf8'), readFileSync(measuredPath, 'utf8'), pricing.plans);
for (const f of OTHERS) {
  const p = join(root, f);
  if (existsSync(p)) found.push(...undatedCounts(f, readFileSync(p, 'utf8')));
}
if (found.length) {
  for (const p of found) process.stderr.write(`FAIL: ${p}\n`);
  process.exit(1);
}
process.stdout.write(
  `Description numbers match docs/MEASURED.md (${CLAIMS.length} claims checked); no undated daily counts in ${OTHERS.length + 1} texts\n`,
);
