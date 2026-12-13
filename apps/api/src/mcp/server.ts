// MCP endpoint /mcp (PRD 4.10, decision 0070): Streamable HTTP, stateless, read-only tools for AI agents that never
// sign. Each tool answers by calling the matching REST route inside this process (Fastify inject), with the caller's
// address and language headers carried over. So a tool call is validated, rate limited, counted for /stats and worded
// exactly like the REST call it stands for, and there is one implementation of each. The two tools that build a
// transaction (a guarded swap, an approval revoke) return it unsigned, for the user's own wallet to sign.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import type { Config } from '../config.js';
import type { Translate } from '../i18n.js';

type Shape = Record<string, z.ZodType>;
type Call = { method: 'GET' | 'POST'; url: string; body?: unknown };

export interface McpTool {
  name: string;
  /** i18n key under `api.mcp.tools`. */
  key: string;
  input: (t: Translate, config: Config) => Shape;
  call: (args: Record<string, unknown>) => Call;
  /** Reshapes a successful answer; without it the tool returns the REST answer as it is. */
  shape?: (answer: Record<string, unknown>, config: Config) => Record<string, unknown>;
}

const enc = encodeURIComponent;

/**
 * The approvals answer with each `revoke` made a whole unsigned transaction for the owner's wallet: approve(spender, 0)
 * for an ERC-20, setApprovalForAll(operator, false) for an NFT collection (built by revokeTx in approvals/service.ts).
 */
export function withRevokeTransactions(answer: Record<string, unknown>, chainId: number): Record<string, unknown> {
  const from = String(answer.owner);
  const items = Array.isArray(answer.items) ? (answer.items as { revoke?: { to: string; data: string } }[]) : [];
  return {
    ...answer,
    items: items.map((i) => (i.revoke ? { ...i, revoke: { chainId, from, to: i.revoke.to, data: i.revoke.data, value: '0x0' } } : i)),
  };
}

/** The tools in the order clients list them; names are fixed by PRD 4.10. */
export const TOOLS: McpTool[] = [
  {
    name: 'kawal_simulate_transaction',
    key: 'simulate',
    input: (t) => ({
      from: z.string().describe(t('api.mcp.args.from')),
      to: z.string().nullable().optional().describe(t('api.mcp.args.to')),
      data: z.string().optional().describe(t('api.mcp.args.data')),
      value: z.string().optional().describe(t('api.mcp.args.value')),
      gas: z.string().optional().describe(t('api.mcp.args.gas')),
      assumeFunded: z.boolean().optional().describe(t('api.mcp.args.assumeFunded')),
    }),
    call: (a) => ({ method: 'POST', url: '/v1/simulate', body: a }),
  },
  {
    name: 'kawal_check_token',
    key: 'token',
    input: (t) => ({
      address: z.string().describe(t('api.mcp.args.token')),
      fresh: z.boolean().optional().describe(t('api.mcp.args.fresh')),
    }),
    call: (a) => ({ method: 'GET', url: `/v1/token/${enc(String(a.address))}${a.fresh ? '?fresh=1' : ''}` }),
  },
  {
    name: 'kawal_list_approvals',
    key: 'approvals',
    input: (t, c) => ({ owner: z.string().describe(t('api.mcp.args.owner', { tld: c.mainnet.names.tld })) }),
    call: (a) => ({ method: 'GET', url: `/v1/approvals/${enc(String(a.owner))}` }),
  },
  {
    name: 'kawal_lend_health',
    key: 'lend',
    input: (t, c) => ({ owner: z.string().describe(t('api.mcp.args.owner', { tld: c.mainnet.names.tld })) }),
    call: (a) => ({ method: 'GET', url: `/v1/lend/${enc(String(a.owner))}` }),
  },
  {
    name: 'kawal_network_status',
    key: 'status',
    input: () => ({}),
    call: () => ({ method: 'GET', url: '/v1/status' }),
  },
  {
    name: 'kawal_guarded_swap_quote',
    key: 'swapQuote',
    input: (t) => ({
      from: z.string().describe(t('api.mcp.args.from')),
      tokenOut: z.string().describe(t('api.mcp.args.tokenOut')),
      amountInWei: z.string().describe(t('api.mcp.args.amountInWei')),
    }),
    call: (a) => ({ method: 'POST', url: '/v1/swap/quote', body: { from: a.from, tokenOut: a.tokenOut, amountIn: a.amountInWei } }),
  },
  {
    name: 'kawal_revoke_approvals',
    key: 'revoke',
    input: (t, c) => ({ owner: z.string().describe(t('api.mcp.args.owner', { tld: c.mainnet.names.tld })) }),
    call: (a) => ({ method: 'GET', url: `/v1/approvals/${enc(String(a.owner))}` }),
    shape: (answer, c) => withRevokeTransactions(answer, c.mainnet.chainId),
  },
  {
    name: 'kawal_token_attestation',
    key: 'attestation',
    input: (t) => ({ token: z.string().describe(t('api.mcp.args.token')) }),
    call: (a) => ({ method: 'GET', url: `/v1/token/${enc(String(a.token))}/attestation` }),
  },
  {
    name: 'kawal_plans',
    key: 'plans',
    input: () => ({}),
    call: () => ({ method: 'GET', url: '/v1/plans' }),
  },
];

/** Headers that decide the client address, the internal flag, the language, the API key and the payment of the inner call. */
function carried(req: FastifyRequest, config: Config): Record<string, string> {
  const names = [
    'x-forwarded-for',
    'accept-language',
    config.limits.proxy.clientIpHeader.toLowerCase(),
    config.limits.stats.internalHeader,
    config.limits.keys.header,
    config.limits.perCall.header,
  ];
  const out: Record<string, string> = {};
  for (const n of names) {
    const v = req.headers[n];
    if (typeof v === 'string') out[n] = v;
  }
  return out;
}

function mcpServer(app: FastifyInstance, req: FastifyRequest, config: Config, version: string): McpServer {
  const server = new McpServer({ name: 'kawal', title: req.t('api.openapi.title'), version }, { instructions: req.t('api.mcp.instructions') });
  const headers = carried(req, config);
  const connectionLang = (req.query as { lang?: string } | undefined)?.lang;
  // Every tool takes `lang`, so an agent can answer one user in Malay over an English connection.
  const langArg = z
    .enum(Object.keys(config.i18n).sort() as [string, ...string[]])
    .optional()
    .describe(req.t('api.mcp.args.lang'));
  for (const tool of TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: req.t(`api.mcp.tools.${tool.key}.title`),
        description: req.t(`api.mcp.tools.${tool.key}.description`),
        inputSchema: { ...tool.input(req.t, config), lang: langArg },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      },
      async ({ lang: asked, ...args }: Record<string, unknown>) => {
        const c = tool.call(args);
        const lang = typeof asked === 'string' ? asked : connectionLang;
        const url = lang ? `${c.url}${c.url.includes('?') ? '&' : '?'}lang=${enc(lang)}` : c.url;
        const res = await app.inject({
          method: c.method,
          url,
          headers: { ...headers, ...(c.body !== undefined ? { 'content-type': 'application/json' } : {}) },
          remoteAddress: req.socket.remoteAddress ?? '127.0.0.1',
          ...(c.body !== undefined ? { payload: JSON.stringify(c.body) } : {}),
        });
        let body: unknown;
        try {
          body = res.json();
        } catch {
          body = { error: 'internal', message: req.t('errors.internal') };
        }
        if (res.statusCode >= 400) {
          const e = body as { error?: string; message?: string };
          return { isError: true, content: [{ type: 'text' as const, text: `${res.statusCode} ${e.error ?? 'error'}: ${e.message ?? ''}`.trim() }] };
        }
        const answer = tool.shape ? tool.shape(body as Record<string, unknown>, config) : (body as Record<string, unknown>);
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(answer) }],
          structuredContent: answer,
        };
      },
    );
  }
  return server;
}

export function registerMcp(app: FastifyInstance, config: Config, version: string): void {
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'mcp-protocol-version',
  };

  app.options('/mcp', async (_req, reply) =>
    reply
      .headers(cors)
      .header('access-control-allow-methods', 'POST, OPTIONS')
      .header('access-control-allow-headers', 'content-type, accept, mcp-protocol-version')
      .code(204)
      .send(),
  );

  // Stateless: no session to resume or stream to open, so GET and DELETE are refused as the spec allows. A person who
  // opens the address in a browser (it asks for HTML, an MCP client does not) is sent to the setup steps instead.
  app.route({
    method: ['GET', 'DELETE'],
    url: '/mcp',
    handler: async (req, reply) => {
      const accept = String(req.headers.accept ?? '');
      if (req.method === 'GET' && accept.includes('text/html') && !accept.includes('text/event-stream')) {
        return reply.code(302).header('cache-control', 'no-store').header('location', '/docs#mcp').send();
      }
      return reply
        .headers(cors)
        .header('allow', 'POST, OPTIONS')
        .code(405)
        .send({ jsonrpc: '2.0', error: { code: -32000, message: req.t('api.mcp.methodNotAllowed') }, id: null });
    },
  });

  app.post('/mcp', async (req, reply) => {
    const server = mcpServer(app, req, config, version);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    reply.hijack();
    for (const [k, v] of Object.entries(cors)) reply.raw.setHeader(k, v);
    reply.raw.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req.raw, reply.raw, req.body);
    } catch (err) {
      req.log.error(err);
      if (!reply.raw.headersSent) {
        reply.raw.writeHead(500, { 'content-type': 'application/json' });
        reply.raw.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: req.t('errors.internal') }, id: null }));
      }
    }
  });
}
