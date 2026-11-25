// Writes apps/web/public/home-preview.json: the answer shown in the home page's first screen.
// The call is an unlimited approval of `previewToken` (config/gallery.json) from the project's demo wallet to a
// placeholder address with no code, so the answer carries two danger warnings. The script previews it once per
// language on the live site and saves both answers; visitors read this file and no fork runs for them. Every
// request carries the internal header, so none is counted in /stats.
// Usage: node scripts/render-home-preview.ts [site]   (default: `site` in config/measure.json)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, root } from './lib/measured.ts';
import { renameTokenKeys } from './lib/token-keys.ts';

const gallery = readJson<{ previewFrom: string; previewSpender: string; previewToken: string }>('config', 'gallery.json');
const mainnet = readJson<{ tokens: Record<string, { address: string }> }>('config', 'mainnet.json');
const limits = readJson<{ stats: { internalHeader: string } }>('config', 'limits.json');
const measure = readJson<{ site: string; preview: { timeoutMs: number; paceMs: number } }>('config', 'measure.json');
const site = (process.argv[2] ?? measure.site).replace(/\/$/, '');
const langs = ['en', 'ms'] as const;

const token = mainnet.tokens[gallery.previewToken];
if (!token) throw new Error(`previewToken ${gallery.previewToken} is not in config/mainnet.json tokens`);
const pad = (hex: string) => hex.toLowerCase().replace(/^0x/, '').padStart(64, '0');
const tx = { from: gallery.previewFrom, to: token.address, data: '0x095ea7b3' + pad(gallery.previewSpender) + 'f'.repeat(64), value: '0' };

interface Answer { success: boolean; block: number; warnings: { level: string }[] }
const preview: Record<string, unknown> = {};
for (const lang of langs) {
  const res = await fetch(`${site}/v1/simulate?lang=${lang}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [limits.stats.internalHeader]: '1' },
    body: JSON.stringify(tx),
    signal: AbortSignal.timeout(measure.preview.timeoutMs),
  });
  if (!res.ok) throw new Error(`preview answered HTTP ${res.status}`);
  const answer = (await res.json()) as Answer;
  const dangers = answer.warnings.filter((w) => w.level === 'danger').length;
  if (!answer.success || dangers < 2) throw new Error(`expected a call that goes through with two danger warnings, got success=${answer.success} dangers=${dangers}`);
  preview[lang] = renameTokenKeys(answer);
  process.stdout.write(`${lang}: block ${answer.block}, ${answer.warnings.length} warnings\n`);
  await new Promise((r) => setTimeout(r, measure.preview.paceMs));
}

const out = join(root, 'apps', 'web', 'public');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'home-preview.json'), JSON.stringify({ builtAt: new Date().toISOString(), tx, preview }) + '\n');
process.stdout.write('apps/web/public/home-preview.json\n');
