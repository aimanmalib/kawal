// POST /mcp: a stateless MCP server whose five read-only tools answer through the REST routes in the same
// process. The doubles below stand in for the services; what is checked is the MCP side: the tool list,
// that a call reaches the right route with the caller's address and language, and that a refused call
// comes back as a tool error rather than a protocol error.
import { describe, expect, it } from 'vitest';
import { buildApp, type AppDeps } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { TOOLS } from '../src/mcp/server.js';
import type { TokenService } from '../src/token/service.js';
import type { PreviewService } from '../src/engine/service.js';

const config = loadConfig();
const TOKEN = config.mainnet.tokens.qusdc!.address;
const ACCEPT = 'application/json, text/event-stream';
const PUBLIC_IP = '203.0.113.9';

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
  it('initializes without a session and lists the five read-only tools', async () => {
    const { rpc } = setup();
    const init = await rpc('initialize', INIT);
    expect(init.status).toBe(200);
    expect(init.headers['mcp-session-id']).toBeUndefined();
    expect(init.headers['access-control-allow-origin']).toBe('*');
    expect(init.body.result!.serverInfo).toMatchObject({ name: 'kawal', version: 'test' });
    expect(init.body.result!.instructions).toContain('kawal_simulate_transaction');

    const list = await rpc('tools/list');
    const tools = list.body.result!.tools as { name: string; title: string; description: string; inputSchema: { properties?: object }; annotations: Record<string, boolean> }[];
    expect(tools.map((t) => t.name)).toEqual(['kawal_simulate_transaction', 'kawal_check_token', 'kawal_list_approvals', 'kawal_lend_health', 'kawal_network_status']);
    for (const t of tools) {
      expect(t.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
      expect(t.title.length).toBeGreaterThan(0);
      expect(t.description.length).toBeGreaterThan(20);
    }
    expect(Object.keys(tools[0]!.inputSchema.properties!)).toEqual(['from', 'to', 'data', 'value', 'gas', 'assumeFunded']);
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
    const ok = await call('kawal_simulate_transaction', { from, to: TOKEN, data: '0x', value: '0x10' });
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
    const doc = (await app.inject({ method: 'GET', url: '/openapi.json' })).json() as { 'x-kawal': { mcp: { path: string; tools: string[]; companion: { url: string } } } };
    expect(doc['x-kawal'].mcp.tools).toEqual(TOOLS.map((t) => t.name));
    expect(doc['x-kawal'].mcp.companion.url).toMatch(/^https:\/\//);
  });
});
