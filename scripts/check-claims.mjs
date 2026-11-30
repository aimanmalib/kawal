#!/usr/bin/env node
// Checks Kawal's main mainnet claims live, from a clone, with Node 20+ and nothing installed (global fetch, JSON-RPC over HTTPS).
// Every address, hash and expected number is read at run time from config/mainnet.json, config/measure.json, README.md,
// docs/MEASURED.md and scripts/lib/oracle-evidence.ts (the GuardedSwap topic); nothing is typed in here.
// Usage: node scripts/check-claims.mjs   (prints one line per claim, then a total; exits 1 when any check fails)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TIMEOUT_MS = 15_000;
const LOG_SPAN = 2_000; // blocks per eth_getLogs request, kept small for the public RPC
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const CONTRACTS = ['router', 'attest', 'lens', 'plans'];

/** The text of a `## heading` section, up to the next `## ` heading. */
export function section(md, heading) {
  const start = md.indexOf(`\n## ${heading}\n`);
  if (start < 0) return '';
  const rest = md.slice(start + 1);
  const end = rest.indexOf('\n## ', 3);
  return end < 0 ? rest : rest.slice(0, end);
}

export function txHashes(text) {
  return [...new Set(text.match(/0x[0-9a-fA-F]{64}/g) ?? [])];
}

/** "9" or "nine" to 9; NaN otherwise. */
export function wordNumber(s) {
  return /^\d+$/.test(s) ? Number(s) : (WORDS[s.toLowerCase()] ?? NaN);
}

function need(value, what) {
  if (value === undefined || value === null || value === '' || Number.isNaN(value)) throw new Error(`could not read ${what}`);
  return value;
}

/** Everything the checks compare against, read from the repo's own files (passed in as text). */
export function readClaims({ mainnet, measureConfig, readme, measured, oracleLib }) {
  const config = JSON.parse(mainnet);
  const k = config.kawal;
  const evidence = section(readme, 'Mainnet evidence');
  const refusedLine = section(measured, 'Project transactions on mainnet').split('\n').find((l) => l.startsWith('- Refused buys:')) ?? '';
  const refused = txHashes(refusedLine);
  if (refused.length !== 2) throw new Error(`expected 2 refused buys in docs/MEASURED.md, found ${refused.length}`);
  for (const h of [...refused, k.evidence.guarded]) {
    if (!evidence.includes(h)) throw new Error(`README "Mainnet evidence" does not name ${h}`);
  }
  return {
    rpc: need(config.rpc?.length ? config.rpc : undefined, 'config/mainnet.json rpc'),
    explorerUrl: need(config.explorer?.url, 'config/mainnet.json explorer.url'),
    explorerApiV2: config.explorer?.apiV2 ?? `${config.explorer?.url}/api/v2`,
    contracts: CONTRACTS.map((name) => ({ name, address: need(k[name], `config/mainnet.json kawal.${name}`) })),
    refused,
    guarded: need(k.evidence?.guarded, 'config/mainnet.json kawal.evidence.guarded'),
    routerBlock: need(k.routerBlock, 'config/mainnet.json kawal.routerBlock'),
    internalWallets: need(k.internalWallets, 'config/mainnet.json kawal.internalWallets').map((a) => a.toLowerCase()),
    swapsThrough: need(Number(evidence.match(/(\d+) went through/)?.[1]), 'README "N went through"'),
    swapsNow: need(Number(evidence.match(/chain now holds (\d+)/)?.[1]), 'README "chain now holds N"'),
    topic: need(oracleLib.match(/GUARDED_SWAP_TOPIC = '(0x[0-9a-f]{64})'/)?.[1], 'GUARDED_SWAP_TOPIC'),
    site: need(JSON.parse(measureConfig).site, 'config/measure.json site').replace(/\/$/, ''),
    mcpTools: need(wordNumber(readme.match(/gives AI agents (\w+) tools/)?.[1] ?? ''), 'README "gives AI agents N tools"'),
    testsBadge: need(Number(readme.match(/badge\/tests-(\d+)/)?.[1]), 'README tests badge'),
    testsMeasured: need(Number(section(measured, 'Tests').match(/^- Tests: (\d+) passed/m)?.[1]), 'docs/MEASURED.md Tests total'),
  };
}

/** The JSON-RPC answer with `id` in an MCP reply, plain JSON or server-sent events. */
export function parseMcpBody(text, contentType, id = 1) {
  if (!(contentType ?? '').includes('text/event-stream')) return JSON.parse(text);
  const messages = text
    .split('\n')
    .filter((l) => l.startsWith('data:'))
    .map((l) => l.slice(5).trim())
    .filter(Boolean)
    .map((d) => JSON.parse(d));
  return messages.find((m) => m.id === id) ?? null;
}

const short = (h) => `${h.slice(0, 10)}…${h.slice(-6)}`;

async function getJson(url, init = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.json();
}

function rpcClient(endpoints) {
  let current = 0;
  return async function rpc(method, params) {
    let lastError;
    for (let n = 0; n < endpoints.length; n++) {
      const url = endpoints[(current + n) % endpoints.length];
      try {
        const body = await getJson(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        });
        if (body.error) throw new Error(`${method}: ${body.error.message ?? JSON.stringify(body.error)}`);
        current = (current + n) % endpoints.length;
        return { result: body.result, host: new URL(url).host };
      } catch (e) {
        lastError = e;
      }
    }
    throw lastError;
  };
}

async function main() {
  const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
  const read = (f) => readFileSync(join(root, f), 'utf8');
  const claims = readClaims({
    mainnet: read('config/mainnet.json'),
    measureConfig: read('config/measure.json'),
    readme: read('README.md'),
    measured: read('docs/MEASURED.md'),
    oracleLib: read('scripts/lib/oracle-evidence.ts'),
  });
  const rpc = rpcClient(claims.rpc);
  const site = { 'x-kawal-internal': '1' };
  let passed = 0;
  let failed = 0;
  const line = (ok, label, text) => {
    if (ok) passed++;
    else failed++;
    process.stdout.write(`${ok ? '✓' : '✗'} ${label.padEnd(12)} ${text}\n`);
  };
  const run = async (label, fn) => {
    try {
      await fn();
    } catch (e) {
      line(false, label, e instanceof Error ? e.message : String(e));
    }
  };

  process.stdout.write(`Kawal claim check against QIE mainnet; values read from config/mainnet.json, README.md and docs/MEASURED.md\n`);

  // 1. The four contracts have code.
  for (const c of claims.contracts) {
    await run(`1 code`, async () => {
      const { result, host } = await rpc('eth_getCode', [c.address, 'latest']);
      const bytes = (result.length - 2) / 2;
      line(bytes > 0, '1 code', `${c.name} ${c.address}: ${bytes} bytes of code (${host})`);
    });
  }

  // 2. Their source is verified on the explorer (Blockscout API v2: the small /addresses answer first, then the
  // /smart-contracts one the API uses). When the explorer itself is down, the remaining contracts are not asked again.
  let explorerDown = null;
  for (const c of claims.contracts) {
    await run('2 verified', async () => {
      if (explorerDown) throw new Error(`${c.name}: not checked, ${explorerDown}`);
      let body;
      try {
        body = await getJson(`${claims.explorerApiV2}/addresses/${c.address}`);
        if (body.is_verified === undefined) body = await getJson(`${claims.explorerApiV2}/smart-contracts/${c.address}`);
      } catch (e) {
        explorerDown = `explorer ${new URL(claims.explorerUrl).host} did not answer (${e instanceof Error ? e.message : String(e)})`;
        throw new Error(`${c.name}: ${explorerDown}`, { cause: e });
      }
      const ok = body.is_verified === true || body.is_fully_verified === true;
      line(ok, '2 verified', `${c.name}: ${ok ? `source verified as ${body.name ?? '?'}` : 'not verified'} on ${new URL(claims.explorerUrl).host}`);
    });
  }

  // 3. The refused buys reverted, the guarded buy went through.
  const receipts = [
    ...claims.refused.map((hash) => ({ hash, kind: 'refused buy', want: '0x0' })),
    { hash: claims.guarded, kind: 'guarded buy', want: '0x1' },
  ];
  for (const r of receipts) {
    await run('3 receipt', async () => {
      const { result } = await rpc('eth_getTransactionReceipt', [r.hash]);
      if (!result) throw new Error(`${r.kind} ${short(r.hash)}: no receipt`);
      const toRouter = result.to?.toLowerCase() === claims.contracts[0].address.toLowerCase();
      line(
        result.status === r.want && toRouter,
        '3 receipt',
        `${r.kind} ${short(r.hash)}: status ${result.status} (want ${r.want}) in block ${Number(result.blockNumber)}, sent to ${toRouter ? 'KawalRouter' : result.to}`,
      );
    });
  }

  // 4. GuardedSwap events from the router's deployment block to the latest block.
  await run('4 swaps', async () => {
    const router = claims.contracts[0].address;
    const latest = Number((await rpc('eth_blockNumber', [])).result);
    const logs = [];
    for (let from = claims.routerBlock; from <= latest; from += LOG_SPAN) {
      const to = Math.min(from + LOG_SPAN - 1, latest);
      if (process.stderr.isTTY) process.stderr.write(`\r  reading GuardedSwap logs: block ${to} of ${latest}, ${logs.length} found `);
      const { result } = await rpc('eth_getLogs', [{ address: router, topics: [claims.topic], fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}` }]);
      logs.push(...result);
    }
    if (process.stderr.isTTY) process.stderr.write('\r\x1b[K');
    const users = logs.map((l) => `0x${l.topics[1].slice(26)}`.toLowerCase());
    const internal = users.filter((u) => claims.internalWallets.includes(u)).length;
    line(
      logs.length >= claims.swapsThrough,
      '4 swaps',
      `${logs.length} GuardedSwap events in blocks ${claims.routerBlock} to ${latest} (README: ${claims.swapsThrough} went through by 29 Nov, ${claims.swapsNow} now); ` +
        `${internal} from the ${claims.internalWallets.length} wallets in config internalWallets, ${logs.length - internal} from other wallets`,
    );
  });

  // 5. The live site answers, and its MCP server lists the tools the README counts.
  await run('5 site', async () => {
    const v = await getJson(`${claims.site}/version.json`, { headers: site });
    line(true, '5 site', `${claims.site}/version.json answered: ${JSON.stringify(v).slice(0, 140)}`);
  });
  await run('5 mcp', async () => {
    const res = await fetch(`${claims.site}/mcp`, {
      method: 'POST',
      headers: { ...site, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${claims.site}/mcp`);
    const tools = parseMcpBody(await res.text(), res.headers.get('content-type'))?.result?.tools ?? [];
    line(tools.length === claims.mcpTools, '5 mcp', `tools/list on ${claims.site}/mcp: ${tools.length} tools (README: ${claims.mcpTools}): ${tools.map((t) => t.name).join(', ')}`);
  });

  // 6. The README test badge matches docs/MEASURED.md (static).
  line(claims.testsBadge === claims.testsMeasured, '6 tests', `README badge says ${claims.testsBadge} tests; docs/MEASURED.md "Tests" says ${claims.testsMeasured} passed`);

  process.stdout.write(`${passed} of ${passed + failed} checks passed${failed ? `, ${failed} failed` : ''}\n`);
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    process.stderr.write(`check-claims: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(1);
  });
}
