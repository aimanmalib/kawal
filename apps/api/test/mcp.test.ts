// POST /mcp: a stateless MCP server whose read-only tools (none of them signs) answer through the REST routes in the
// same process. The doubles below stand in for the services; what is checked is the MCP side: the tool list, that a
// call reaches the right route with the caller's address and language, that a refused call comes back as a tool
// error rather than a protocol error, and that the tools building a transaction return it unsigned.
import { readFileSync } from 'node:fs';
import { decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import { buildApp, type AppDeps } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { erc20Abi, erc721Abi } from '../src/engine/abi.js';
import { TOOLS } from '../src/mcp/server.js';
import { revokeTx, type ApprovalService } from '../src/approvals/service.js';
import type { QuoteService } from '../src/swap/quote.js';
import type { AttestationIndex } from '../src/token/attestations.js';
import type { TokenService } from '../src/token/service.js';
import type { PreviewService } from '../src/engine/service.js';
import { Chain } from '../src/engine/chain.js';
import { PaidCallStore, paymentInfo } from '../src/plans/pay-per-call.js';

const config = loadConfig();
const TOKEN = config.mainnet.tokens.qusdc!.address;
const ACCEPT = 'application/json, text/event-stream';
const PUBLIC_IP = '203.0.113.9';
const OWNER = '0x00000000000000000000000000000000000000a1';
const SPENDER = '0x00000000000000000000000000000000000000c3';
const NFT = '0x00000000000000000000000000000000000000d4';
const ms = (key: string) => key.split('.').reduce<unknown>((node, k) => (node as Record<string, unknown>)[k], config.i18n.ms) as string;

type Rpc = { jsonrpc: string; id: number; result?: Record<string, unknown>; error?: { code: number; message: string } };

function setup(extra: Partial<AppDeps> = {}) {
  const bumps: string[] = [];
  const seen: { token: string; fresh: boolean }[] = [];
  const simulated: unknown[] = [];
  const tokens = {
    check: async (token: string, fresh = false) => {
      seen.push({ token, fresh });
      return { token, verdict: 1, reasons: [], block: 7 };
    },
    list: async () => ({ builtAt: 0, tokens: [] }),
  } as unknown as TokenService;
  const service = {
    simulate: async (req: unknown) => {
      simulated.push(req);
      return { success: true, warnings: [], block: 9, cached: false };
    },
  } as unknown as PreviewService;
  const usage = { bump: (k: string) => void bumps.push(k), sawToken: () => undefined, summary: () => ({ rows: [], tokensByDay: {} }) };
  const status = { status: { get: async () => ({ block: 42 }) as never }, usage, swaps: { read: async () => null } };
  const app = buildApp({ config, tokens, service, usage, status, version: 'test', ...extra });
  let id = 0;
  const rpc = async (method: string, params: Record<string, unknown> = {}, opts: { url?: string; headers?: Record<string, string>; ip?: string } = {}) => {
    const res = await app.inject({
      method: 'POST',
      url: opts.url ?? '/mcp',
      remoteAddress: opts.ip ?? PUBLIC_IP,
      headers: { 'content-type': 'application/json', accept: ACCEPT, ...opts.headers },
      payload: { jsonrpc: '2.0', id: ++id, method, params },
    });
    return { status: res.statusCode, headers: res.headers, body: res.json() as Rpc };
  };
  const call = (name: string, args: Record<string, unknown>, opts?: Parameters<typeof rpc>[2]) => rpc('tools/call', { name, arguments: args }, opts);
  return { app, rpc, call, bumps, seen, simulated };
}

const INIT = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } };

describe('POST /mcp', () => {
  it('initializes without a session and lists the read-only tools, each taking a language', async () => {
    const { rpc } = setup();
    const init = await rpc('initialize', INIT);
    expect(init.status).toBe(200);
    expect(init.headers['mcp-session-id']).toBeUndefined();
    expect(init.headers['access-control-allow-origin']).toBe('*');
    expect(init.body.result!.serverInfo).toMatchObject({ name: 'kawal', version: 'test' });
    expect(init.body.result!.instructions).toContain('kawal_simulate_transaction');
    expect(init.body.result!.instructions).toContain('kawal_revoke_approvals');

    const list = await rpc('tools/list');
    type Listed = { name: string; title: string; description: string; inputSchema: { properties?: Record<string, { enum?: string[] }> }; annotations: Record<string, boolean> };
    const tools = list.body.result!.tools as Listed[];
    expect(tools.map((t) => t.name)).toEqual([
      'kawal_simulate_transaction',
      'kawal_check_token',
      'kawal_list_approvals',
      'kawal_lend_health',
      'kawal_network_status',
      'kawal_guarded_swap_quote',
      'kawal_revoke_approvals',
      'kawal_token_attestation',
      'kawal_plans',
    ]);
    for (const t of tools) {
      expect(t.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
      expect(t.title.length).toBeGreaterThan(0);
      expect(t.description.length).toBeGreaterThan(20);
      expect(t.inputSchema.properties!.lang!.enum).toEqual(['en', 'ms']);
    }
    const args = (name: string) => Object.keys(tools.find((t) => t.name === name)!.inputSchema.properties!);
    expect(args('kawal_simulate_transaction')).toEqual(['from', 'to', 'data', 'value', 'gas', 'assumeFunded', 'lang']);
    expect(args('kawal_guarded_swap_quote')).toEqual(['from', 'tokenOut', 'amountInWei', 'lang']);
    expect(args('kawal_revoke_approvals')).toEqual(['owner', 'lang']);
    expect(args('kawal_token_attestation')).toEqual(['token', 'lang']);
    expect(args('kawal_plans')).toEqual(['lang']);
  });

  it('words one call in the language its lang argument asks for, over an English connection', async () => {
    const { call } = setup();
    const en = (await call('kawal_check_token', { address: TOKEN })).body.result as { structuredContent: { verdictLabel: string } };
    const asked = (await call('kawal_check_token', { address: TOKEN, lang: 'ms' })).body.result as { structuredContent: { verdictLabel: string } };
    expect(asked.structuredContent.verdictLabel).toBe(ms('token.verdict.1'));
    expect(en.structuredContent.verdictLabel).not.toBe(asked.structuredContent.verdictLabel);
    const unknown = (await call('kawal_plans', { lang: 'fr' })).body.result as { isError: boolean; content: { text: string }[] };
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0]!.text).toMatch(/lang/);
  });

  it('words tool titles in Malay for ?lang=ms and for Accept-Language', async () => {
    const { rpc } = setup();
    const en = (await rpc('tools/list')).body.result!.tools as { title: string }[];
    const ms = (await rpc('tools/list', {}, { url: '/mcp?lang=ms' })).body.result!.tools as { title: string }[];
    const header = (await rpc('tools/list', {}, { headers: { 'accept-language': 'ms' } })).body.result!.tools as { title: string }[];
    expect(ms[0]!.title).not.toBe(en[0]!.title);
    expect(header.map((t) => t.title)).toEqual(ms.map((t) => t.title));
  });

  it('answers kawal_check_token through GET /v1/token and counts it as public use from the caller address', async () => {
    const { call, seen, bumps } = setup();
    const res = await call('kawal_check_token', { address: TOKEN, fresh: true });
    const result = res.body.result as { isError?: boolean; structuredContent: { verdict: number; verdictLabel: string }; content: { text: string }[] };
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ verdict: 1, block: 7 });
    expect(result.structuredContent.verdictLabel.length).toBeGreaterThan(0);
    expect(JSON.parse(result.content[0]!.text)).toEqual(result.structuredContent);
    expect(seen).toEqual([{ token: TOKEN, fresh: true }]);
    expect(bumps).toEqual(['tokenChecks']);
  });

  it('carries the internal header and a private caller address to the inner route, so neither is counted', async () => {
    const { call, bumps } = setup();
    await call('kawal_check_token', { address: TOKEN }, { headers: { [config.limits.stats.internalHeader]: '1' } });
    await call('kawal_check_token', { address: TOKEN }, { ip: '10.0.0.4' });
    expect(bumps).toEqual([]);
  });

  it('passes kawal_simulate_transaction to POST /v1/simulate with the REST validation', async () => {
    const { call, simulated } = setup();
    const from = '0x00000000000000000000000000000000000000aa';
    const ok = await call('kawal_simulate_transaction', { from, to: TOKEN, data: '0x', value: '0x10', lang: 'ms' });
    expect((ok.body.result as { structuredContent: { block: number } }).structuredContent.block).toBe(9);
    expect(simulated).toEqual([{ from, to: TOKEN, data: '0x', value: 16n, assumeFunded: false }]);

    const bad = await call('kawal_simulate_transaction', { from: '0x12' });
    const result = bad.body.result as { isError: boolean; content: { text: string }[] };
    expect(bad.body.error).toBeUndefined();
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toMatch(/^400 invalid_request: /);
    expect(simulated).toHaveLength(1);
  });

  it('shares the REST rate limit with the route it calls', async () => {
    const { call } = setup();
    const n = config.limits.tokenCheck.freshPerMinutePerIp;
    for (let i = 0; i < n; i++) expect((await call('kawal_check_token', { address: TOKEN, fresh: true })).body.result!.isError).toBeFalsy();
    const over = (await call('kawal_check_token', { address: TOKEN, fresh: true })).body.result as { isError: boolean; content: { text: string }[] };
    expect(over.isError).toBe(true);
    expect(over.content[0]!.text).toMatch(/^429 rate_limited/);
  });

  it('answers kawal_network_status, and reports a service this server does not run as a tool error', async () => {
    const { call } = setup();
    expect((await call('kawal_network_status', {})).body.result!.structuredContent).toEqual({ block: 42 });
    const lend = (await call('kawal_lend_health', { owner: TOKEN })).body.result as { isError: boolean; content: { text: string }[] };
    expect(lend.isError).toBe(true);
    expect(lend.content[0]!.text).toMatch(/^404 /);
  });

  it('sends a browser that opens /mcp to the setup steps on /docs', async () => {
    const { app } = setup();
    const res = await app.inject({ method: 'GET', url: '/mcp', headers: { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' } });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/docs#mcp');
  });

  it('refuses GET and DELETE with 405 and answers the CORS preflight', async () => {
    const { app } = setup();
    for (const method of ['GET', 'DELETE'] as const) {
      const res = await app.inject({ method, url: '/mcp' });
      expect(res.statusCode).toBe(405);
      expect(res.headers.allow).toBe('POST, OPTIONS');
      expect(res.json()).toMatchObject({ jsonrpc: '2.0', error: { code: -32000 } });
    }
    const pre = await app.inject({ method: 'OPTIONS', url: '/mcp' });
    expect(pre.statusCode).toBe(204);
    expect(pre.headers['access-control-allow-headers']).toContain('mcp-protocol-version');
  });

  it('names every tool in the OpenAPI document so /docs lists what the server serves', async () => {
    const { app } = setup();
    const doc = (await app.inject({ method: 'GET', url: '/openapi.json' })).json() as {
      paths: Record<string, Record<string, { description: string }>>;
      'x-kawal': { mcp: { path: string; tools: string[]; companion: { url: string } } };
    };
    expect(doc['x-kawal'].mcp.tools).toEqual(TOOLS.map((t) => t.name));
    expect(doc['x-kawal'].mcp.companion.url).toMatch(/^https:\/\//);
    expect(doc.paths['/mcp']!.post!.description).toContain(`${TOOLS.length} read-only tools that never sign`);
  });
});

type Result = { isError?: boolean; content: { text: string }[]; structuredContent: Record<string, unknown> };
const result = (r: { body: Rpc }) => r.body.result as unknown as Result;

describe('MCP tools that build an unsigned transaction', () => {
  const ROUTER = config.mainnet.kawal.router!;
  const quote = (from: string) => ({
    block: 9,
    router: ROUTER,
    amountIn: '1000000000000000000',
    guard: { minOut: '990', maxTaxBps: 100, maxOracleDevBps: 300, probeBps: 0, maxOracleAge: 86400 },
    ack: null,
    tx: { chainId: 1990, from, to: ROUTER, data: '0x1234', value: '0xde0b6b3a7640000', gas: '0x30d40' },
    preview: { block: 9, success: true, warnings: [{ id: 'R16', level: 'info', subject: null, params: { blocks: 9 } }] },
  });

  it('kawal_guarded_swap_quote posts amountInWei to POST /v1/swap/quote and returns the limits and the unsigned router call', async () => {
    const asked: unknown[] = [];
    const quotes = {
      quote: async (req: { from: string }) => {
        asked.push(req);
        return quote(req.from);
      },
    } as unknown as QuoteService;
    const { call, bumps } = setup({ quotes });
    const res = result(await call('kawal_guarded_swap_quote', { from: OWNER, tokenOut: TOKEN, amountInWei: '1000000000000000000', lang: 'ms' }));
    expect(res.isError).toBeFalsy();
    expect(asked).toEqual([{ from: OWNER, tokenOut: TOKEN, amountIn: 10n ** 18n }]);
    expect(res.structuredContent).toMatchObject({ guard: quote(OWNER).guard, tx: quote(OWNER).tx, staleAfterBlocks: config.rules.R16.maxBlocksBehind });
    const preview = res.structuredContent.preview as { warnings: { title: string }[] };
    expect(preview.warnings[0]!.title).toBe(ms('rules.R16.title').replace('{blocks}', '9'));
    expect(bumps).toEqual(['swapQuotes']);

    const bad = result(await call('kawal_guarded_swap_quote', { from: OWNER, tokenOut: TOKEN, amountInWei: '1.5' }));
    expect(bad.isError).toBe(true);
    expect(bad.content[0]!.text).toMatch(/^400 invalid_request: .*amountIn/);
    expect(asked).toHaveLength(1);
  });

  it('kawal_guarded_swap_quote is a tool error while guarded swaps are closed', async () => {
    const { call } = setup();
    const res = result(await call('kawal_guarded_swap_quote', { from: OWNER, tokenOut: TOKEN, amountInWei: '1' }));
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/^404 swap_unavailable/);
  });

  it('kawal_revoke_approvals returns each approval with the whole unsigned transaction that revokes it', async () => {
    const items = [
      { kind: 'erc20' as const, token: TOKEN.toLowerCase(), spender: SPENDER },
      { kind: 'operator' as const, token: NFT, spender: SPENDER },
    ].map((p) => ({ ...p, symbol: null, amount: p.kind === 'erc20' ? '5' : null, warnings: [{ id: 'R02', level: 'danger', subject: SPENDER, params: {} }], revoke: revokeTx(p) }));
    const service = { list: async (owner: string) => ({ owner, block: 5, fromBlock: 0, items, cleared: 1, unreadable: 0, truncated: false, checkedAt: 0 }) } as unknown as ApprovalService;
    const { call } = setup({ approvals: { service, resolve: async (label) => (label === 'alice' ? OWNER : null) } });

    const res = result(await call('kawal_revoke_approvals', { owner: 'alice.qie' }));
    expect(res.isError).toBeFalsy();
    const out = res.structuredContent as { owner: string; name: string; cleared: number; items: { warnings: { title: string }[]; revoke: Record<string, string | number> }[] };
    expect(out).toMatchObject({ owner: OWNER, name: 'alice.qie', cleared: 1 });
    expect(out.items[0]!.warnings[0]!.title.length).toBeGreaterThan(0);
    for (const [i, item] of out.items.entries()) {
      expect(item.revoke).toEqual({ chainId: config.mainnet.chainId, from: OWNER, to: items[i]!.token, data: items[i]!.revoke.data, value: '0x0' });
    }
    const [erc20, nft] = out.items.map((i) => i.revoke.data as `0x${string}`);
    expect(decodeFunctionData({ abi: erc20Abi, data: erc20! })).toMatchObject({ functionName: 'approve', args: [expect.stringMatching(/c3$/i), 0n] });
    expect(decodeFunctionData({ abi: erc721Abi, data: nft! })).toMatchObject({ functionName: 'setApprovalForAll', args: [expect.stringMatching(/c3$/i), false] });

    // The REST route keeps its own shape; only the tool's answer carries the whole transaction.
    expect(result(await call('kawal_list_approvals', { owner: OWNER })).structuredContent.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ revoke: items[0]!.revoke })]),
    );
    const missing = result(await call('kawal_revoke_approvals', { owner: 'nobody.qie' }));
    expect(missing.content[0]!.text).toMatch(/^404 name_not_found/);
  });
});

describe('MCP tools that read the chain record or config', () => {
  const ATTEST = '0x00000000000000000000000000000000000a7e57';
  const ATTESTER = '0x0000000000000000000000000000000000000a11';
  const found = { verdict: 2, reportBlock: 228, reportHash: '0x' + '1'.repeat(64), block: 230, tx: '0x' + 'f'.repeat(64) };
  const index = (enabled: boolean) =>
    ({
      enabled,
      source: { attest: ATTEST, attester: ATTESTER },
      latest: (t: string) => (t.toLowerCase() === TOKEN.toLowerCase() ? found : null),
      summary: () => ({ count: 1, batches: 1, tokens: 1, last: { block: 230, tx: found.tx }, toBlock: 240 }),
    }) as unknown as AttestationIndex;

  it('kawal_token_attestation answers from the attestation index and runs no check', async () => {
    const { call, seen, bumps, app } = setup({ attestations: index(true) });
    const res = result(await call('kawal_token_attestation', { token: TOKEN, lang: 'ms' }));
    expect(res.structuredContent).toEqual({
      token: TOKEN.toLowerCase(),
      attest: ATTEST,
      attester: ATTESTER,
      readToBlock: 240,
      attestation: { ...found, verdictLabel: ms('token.verdict.2') },
    });
    const none = result(await call('kawal_token_attestation', { token: OWNER }));
    expect(none.structuredContent.attestation).toBeNull();
    expect(seen).toEqual([]);
    expect(bumps).toEqual([]);
    const bad = result(await call('kawal_token_attestation', { token: '0x12' }));
    expect(bad.content[0]!.text).toMatch(/^400 invalid_request/);
    expect((await app.inject({ method: 'GET', url: `/v1/token/${TOKEN}/attestation` })).headers['access-control-allow-origin']).toBe('*');
  });

  it('kawal_token_attestation says null with no attester configured', async () => {
    for (const extra of [{}, { attestations: index(false) }]) {
      const { call } = setup(extra);
      expect(result(await call('kawal_token_attestation', { token: TOKEN })).structuredContent).toMatchObject({ readToBlock: null, attestation: null });
    }
  });

  it('kawal_plans returns the plans catalog of GET /v1/plans and the payment contract once config names one', async () => {
    const file = JSON.parse(readFileSync(new URL('../../../config/pricing.json', import.meta.url), 'utf8')) as { plans: { id: string }[] };
    const { call, app } = setup();
    const res = result(await call('kawal_plans', {}));
    expect(res.structuredContent).toEqual((await app.inject({ method: 'GET', url: '/v1/plans' })).json());
    expect((res.structuredContent.plans as { id: string }[]).map((p) => p.id)).toEqual(file.plans.map((p) => p.id));
    expect(res.structuredContent.contract).toBe(config.mainnet.kawal.plans);

    const contract = '0x00000000000000000000000000000000000000f0';
    const withContract: Config = { ...config, mainnet: { ...config.mainnet, kawal: { ...config.mainnet.kawal, plans: contract } } };
    expect(result(await setup({ config: withContract }).call('kawal_plans', {})).structuredContent.contract).toBe(contract);
  });
});

describe('pay per call through the MCP tools', () => {
  const info = paymentInfo(config);
  const PAID = '0x' + '1'.padStart(64, '0');
  const word = (a: string) => '0x' + a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  /** A chain where PAID is a recent transfer of the price to the treasury. */
  const chain = new Chain(
    'fake',
    async (_url, method, params) => {
      if (method === 'eth_blockNumber') return '0x1000';
      if ((params[0] as string).toLowerCase() !== PAID) return null;
      const transfer = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
      return { status: '0x1', blockNumber: '0xfff', logs: [{ address: info.token, topics: [transfer, word(OWNER), word(info.payTo!)], data: word(BigInt(info.amount).toString(16)) }] };
    },
    1000,
  );
  const paying = () => {
    const store = new PaidCallStore(':memory:');
    const claimed: string[] = [];
    const claim = store.claim.bind(store);
    store.claim = (hash, payer, amount, at) => (claimed.push(hash), claim(hash, payer, amount, at));
    return { ...setup({ payments: { chain, store } }), claimed };
  };
  type ToolResult = { isError?: boolean; content: { text: string }[] };

  it('does not use the transfer up on a request that calls no tool', async () => {
    const { rpc, claimed } = paying();
    expect((await rpc('initialize', INIT, { headers: { [info.header]: PAID } })).status).toBe(200);
    expect((await rpc('tools/list', {}, { headers: { [info.header]: PAID } })).status).toBe(200);
    expect(claimed).toEqual([]);
  });

  it('pays for one tool call over the limit, and the same transfer does not pay for a second', async () => {
    const { call, claimed } = paying();
    const n = config.limits.tokenCheck.freshPerMinutePerIp;
    for (let i = 0; i < n; i++) await call('kawal_check_token', { address: TOKEN, fresh: true });
    const paid = { headers: { [info.header]: PAID } };
    const once = (await call('kawal_check_token', { address: TOKEN, fresh: true }, paid)).body.result as ToolResult;
    expect(once.isError).toBeFalsy();
    expect(claimed).toEqual([PAID]);
    const twice = (await call('kawal_check_token', { address: TOKEN, fresh: true }, paid)).body.result as ToolResult;
    expect(twice.isError).toBe(true);
    expect(twice.content[0]!.text).toMatch(/^402 payment_invalid/);
  });
});
