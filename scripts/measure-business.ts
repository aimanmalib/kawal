// Business Potential with measured numbers: reads the live token board (/v1/tokens) for demand, counts the lines
// of the integration examples, checks that neither the examples nor the SDK ask for a key or an account, and
// quotes the free limits from config/limits.json. Writes the "measure-business" section of docs/MEASURED.md.
// The request carries the internal header, so it is not counted as use.
// Usage: node scripts/measure-business.ts   (Node 22 runs TypeScript directly)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { boardDemand, businessLines, codeLines, CREDENTIAL, type BoardToken, type FreeLimits } from './lib/business.ts';
import { readJson, root, utcMinute, writeSection } from './lib/measured.ts';

const cfg = readJson<{ site: string; tokens: { timeoutMs: number } }>('config', 'measure.json');
const limits = readJson<FreeLimits & { stats: { internalHeader: string } }>('config', 'limits.json');

const res = await fetch(`${cfg.site}/v1/tokens`, { headers: { [limits.stats.internalHeader]: '1' }, signal: AbortSignal.timeout(cfg.tokens.timeoutMs) });
if (!res.ok) throw new Error(`/v1/tokens answered HTTP ${res.status}`);
const board = (await res.json()) as { builtAt?: number; tokens: BoardToken[] };
const demand = boardDemand(board.tokens);
if (demand.tokens === 0) throw new Error('the board lists no token; measure again after it is built');

const tsFiles = (dir: string) => readdirSync(join(root, dir)).filter((f) => f.endsWith('.ts')).sort().map((f) => `${dir}/${f}`);
const examples = tsFiles('examples').map((file) => ({ file, lines: codeLines(readFileSync(join(root, file), 'utf8')) }));
const credentialFiles = [...tsFiles('examples'), ...tsFiles('packages/sdk/src')].filter((f) => CREDENTIAL.test(readFileSync(join(root, f), 'utf8')));

writeSection('measure-business', businessLines({
  at: utcMinute(),
  site: cfg.site,
  builtAt: typeof board.builtAt === 'number' ? utcMinute(new Date(board.builtAt)) : null,
  demand,
  examples,
  credentialFiles,
  limits,
}));
process.stdout.write(`business: ${demand.notBuyable}/${demand.tokens} not buyable, topHolder ${demand.topHolder}, examples ${examples.map((e) => e.lines).join('/')}, credential files ${credentialFiles.length} -> docs/MEASURED.md\n`);
