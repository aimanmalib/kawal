// Records the RPC answers one QIELend read needs into test/fixtures/lend-live.json, so the offline suite
// replays a real borrower at a pinned block. Run: `npx tsx test/record-lend.ts <account> <block>` (from apps/api).
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';
import { Chain } from '../src/engine/chain.js';
import { httpRpc } from '../src/engine/rpc.js';
import { readLend } from '../src/lend/reader.js';

const [account, block] = process.argv.slice(2);
if (!account || !block) throw new Error('usage: record-lend.ts <account> <block>');
const config = loadConfig();
const calls: Record<string, unknown> = {};
const chain = new Chain(config.mainnet.rpc[0]!, async (url, method, params, timeoutMs) => {
  const out = await httpRpc(url, method, params, timeoutMs);
  const c = params[0] as { to: string; data: string };
  calls[`${c.to.toLowerCase()}:${c.data}`] = out;
  return out;
}, 15_000);
await readLend(chain, config.mainnet, account, Number(block), 1);
const file = fileURLToPath(new URL('./fixtures/lend-live.json', import.meta.url));
writeFileSync(file, JSON.stringify({ account: account.toLowerCase(), block: Number(block), calls }, null, 2) + '\n');
