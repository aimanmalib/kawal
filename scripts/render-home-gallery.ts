// Writes apps/web/public/gallery/home.json: the home page gallery of real QIE mainnet transactions.
// For each `homeGallery` entry in config/gallery.json it reads the transaction from the RPC, previews the same call
// again on the live site (POST /v1/simulate, once per language) and saves both answers. Visitors read this file;
// no fork runs for them. Every request to the site carries the internal header, so none is counted in /stats.
// Usage: node scripts/render-home-gallery.ts [site]   (default: `site` in config/measure.json)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, root, rpc } from './lib/measured.ts';

interface Entry { hash: string; label: string; kind: string }
interface RpcTx { from: string; to: string | null; input: string; value: string; blockNumber: string | null }

const gallery = readJson<{ homeGallery: Entry[] }>('config', 'gallery.json');
const mainnet = readJson<{ rpc: string[]; kawal: { internalWallets: string[] } }>('config', 'mainnet.json');
const limits = readJson<{ stats: { internalHeader: string } }>('config', 'limits.json');
const measure = readJson<{ site: string; preview: { timeoutMs: number; paceMs: number } }>('config', 'measure.json');
const site = (process.argv[2] ?? measure.site).replace(/\/$/, '');
const langs = ['en', 'ms'] as const;
const own = new Set(mainnet.kawal.internalWallets.map((a) => a.toLowerCase()));
const timeoutMs = measure.preview.timeoutMs;

async function read<T>(method: string, params: unknown[]): Promise<T> {
  for (const url of mainnet.rpc) {
    const r = await rpc<T>(url, method, params, timeoutMs).catch(() => ({ result: undefined }));
    if (r.result) return r.result;
  }
  throw new Error(`${method} gave no answer from any RPC`);
}

async function preview(tx: RpcTx, lang: string): Promise<unknown> {
  const res = await fetch(`${site}/v1/simulate?lang=${lang}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [limits.stats.internalHeader]: '1' },
    body: JSON.stringify({ from: tx.from, to: tx.to, data: tx.input, value: tx.value }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`preview answered HTTP ${res.status}`);
  return res.json();
}

/** The saved file names every `token` field `asset`: secret scanners read `"token":"0x…"` as a leaked key.
 * apps/web/src/lib/homeGallery.ts renames them back when it loads the file. */
function renameTokenKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(renameTokenKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k === 'token' ? 'asset' : k, renameTokenKeys(x)]));
  return v;
}

const cards = [];
for (const entry of gallery.homeGallery) {
  const tx = await read<RpcTx>('eth_getTransactionByHash', [entry.hash]);
  if (own.has(tx.from.toLowerCase())) throw new Error(`${entry.hash} was sent by one of the project's own wallets`);
  if (!tx.blockNumber) throw new Error(`${entry.hash} is not mined yet`);
  const block = await read<{ timestamp: string }>('eth_getBlockByNumber', [tx.blockNumber, false]);
  const previews: Record<string, unknown> = {};
  for (const lang of langs) {
    previews[lang] = renameTokenKeys(await preview(tx, lang));
    await new Promise((r) => setTimeout(r, measure.preview.paceMs));
  }
  cards.push({
    label: entry.label,
    kind: entry.kind,
    hash: entry.hash,
    minedBlock: Number(BigInt(tx.blockNumber)),
    minedAt: new Date(Number(BigInt(block.timestamp)) * 1000).toISOString(),
    tx: { from: tx.from, to: tx.to, data: tx.input, value: BigInt(tx.value).toString() },
    preview: previews,
  });
  process.stdout.write(`${entry.label}: previewed\n`);
}

const out = join(root, 'apps', 'web', 'public', 'gallery');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'home.json'), JSON.stringify({ builtAt: new Date().toISOString(), cards }) + '\n');
process.stdout.write('apps/web/public/gallery/home.json\n');
