// GET /openapi.json (and /v1/openapi.json): an OpenAPI 3.1 description of every /v1 route, the badge and /mcp (PRD 4.10).
// Request body schemas come from the same Zod schemas the routes validate with, rate limits from
// limits.json, and every summary from config/i18n (`?lang=ms` gives the Malay text). The /docs page
// renders this document, so what the page lists is what the server answers.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Config } from '../config.js';
import type { Translate } from '../i18n.js';
import { simulateBody } from '../routes/simulate.js';
import { swapQuoteBody } from '../routes/swap.js';
import { keyBody } from '../routes/keys.js';
import { TOOLS } from '../mcp/server.js';

type Method = 'get' | 'post' | 'delete';
type Response = 'ok' | 'created' | 'keyCreated' | 'deleted' | 'bad' | 'unauthorized' | 'forbidden' | 'notFound' | 'closed' | 'limited' | 'busy' | 'timeout' | 'unavailable';
type Param = 'address' | 'owner' | 'hash' | 'id' | 'locale' | 'fresh' | 'account';
type Limit = { perMinute: number } | { perDay: number };

export interface Operation {
  method: Method;
  path: string;
  id: string;
  tag: 'preview' | 'tokens' | 'swap' | 'wallet' | 'plans' | 'watch' | 'network' | 'agents' | 'meta';
  params?: Param[];
  body?: Record<string, unknown>;
  limit?: Limit;
  responses: Response[];
}

const CODES: Record<Response, string> = {
  ok: '200',
  created: '201',
  keyCreated: '201',
  deleted: '204',
  bad: '400',
  unauthorized: '401',
  forbidden: '403',
  notFound: '404',
  closed: '404',
  limited: '429',
  busy: '429',
  timeout: '504',
  unavailable: '503',
};

const PARAM_IN: Record<Param, 'path' | 'query'> = { address: 'path', owner: 'path', hash: 'path', id: 'path', locale: 'path', fresh: 'query', account: 'query' };

const PARAM_SCHEMA: Record<Param, Record<string, unknown>> = {
  address: { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' },
  owner: { type: 'string', maxLength: 253, description: '0x address or name.qie' },
  hash: { type: 'string', pattern: '^0x[0-9a-fA-F]{64}$' },
  id: { type: 'string', pattern: '^[A-Za-z0-9_-]{16}$' },
  locale: { type: 'string' },
  fresh: { type: 'string', enum: ['1'] },
  account: { type: 'string', pattern: '^0x[0-9a-fA-F]{40}$' },
};

function bodySchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

/** Every public route, in the order /docs lists them. */
export function operations(config: Config): Operation[] {
  const l = config.limits;
  const watchBody = {
    type: 'object',
    required: ['address'],
    properties: {
      address: { type: 'string', maxLength: 253, description: '0x address or name.qie' },
      webhook: { type: 'string', format: 'uri', maxLength: 2048, description: 'https only' },
    },
  };
  // One JSON-RPC 2.0 message as MCP Streamable HTTP carries it; the tools themselves are listed by tools/list.
  const rpcBody = {
    type: 'object',
    required: ['jsonrpc', 'method'],
    properties: { jsonrpc: { const: '2.0' }, id: { type: ['string', 'integer'] }, method: { type: 'string' }, params: { type: 'object' } },
  };
  return [
    { method: 'post', path: '/v1/simulate', id: 'simulateTransaction', tag: 'preview', body: bodySchema(simulateBody(l.simulate.maxDataBytes)), limit: { perMinute: l.rateLimit.simulatePerMinutePerIp }, responses: ['ok', 'bad', 'limited', 'busy', 'unavailable', 'timeout'] },
    { method: 'get', path: '/v1/tx/{hash}', id: 'readTransaction', tag: 'preview', params: ['hash'], limit: { perMinute: l.txLookup.perMinutePerIp }, responses: ['ok', 'bad', 'notFound', 'limited', 'unavailable'] },
    { method: 'get', path: '/v1/token/{address}', id: 'checkToken', tag: 'tokens', params: ['address', 'fresh'], limit: { perMinute: l.tokenCheck.freshPerMinutePerIp }, responses: ['ok', 'bad', 'limited', 'unavailable', 'timeout'] },
    { method: 'get', path: '/v1/token/{address}/attestation', id: 'tokenAttestation', tag: 'tokens', params: ['address'], responses: ['ok', 'bad'] },
    { method: 'get', path: '/badge/token/{address}.svg', id: 'tokenBadge', tag: 'tokens', params: ['address'], responses: ['ok', 'bad'] },
    { method: 'get', path: '/v1/tokens', id: 'listTokens', tag: 'tokens', responses: ['ok', 'unavailable'] },
    { method: 'get', path: '/v1/swap/config', id: 'swapConfig', tag: 'swap', responses: ['ok', 'closed'] },
    { method: 'post', path: '/v1/swap/quote', id: 'quoteGuardedSwap', tag: 'swap', body: bodySchema(swapQuoteBody(config)), limit: { perMinute: l.swap.quotePerMinutePerIp }, responses: ['ok', 'bad', 'closed', 'limited', 'unavailable', 'timeout'] },
    { method: 'get', path: '/v1/approvals/{owner}', id: 'listApprovals', tag: 'wallet', params: ['owner'], limit: { perMinute: l.approvals.perMinutePerIp }, responses: ['ok', 'bad', 'notFound', 'limited', 'unavailable'] },
    { method: 'get', path: '/v1/lend/{owner}', id: 'lendHealth', tag: 'wallet', params: ['owner'], limit: { perMinute: l.lend.perMinutePerIp }, responses: ['ok', 'bad', 'notFound', 'limited', 'unavailable'] },
    { method: 'get', path: '/v1/plans', id: 'listPlans', tag: 'plans', responses: ['ok'] },
    { method: 'get', path: '/v1/plans/{owner}', id: 'accountPlans', tag: 'plans', params: ['owner'], limit: { perMinute: l.plans.perMinutePerIp }, responses: ['ok', 'bad', 'notFound', 'limited', 'unavailable'] },
    { method: 'get', path: '/v1/keys/challenge', id: 'keyChallenge', tag: 'plans', params: ['account'], limit: { perMinute: l.keys.perMinutePerIp }, responses: ['ok', 'bad', 'limited'] },
    { method: 'post', path: '/v1/keys', id: 'createKey', tag: 'plans', body: bodySchema(keyBody), limit: { perMinute: l.keys.perMinutePerIp }, responses: ['keyCreated', 'bad', 'unauthorized', 'forbidden', 'limited', 'unavailable'] },
    { method: 'post', path: '/v1/watch', id: 'createWatch', tag: 'watch', body: watchBody, limit: { perDay: l.watch.subscriptionsPerIpPerDay }, responses: ['created', 'bad', 'limited'] },
    { method: 'delete', path: '/v1/watch/{id}', id: 'deleteWatch', tag: 'watch', params: ['id'], responses: ['deleted', 'notFound'] },
    { method: 'get', path: '/v1/watch/{id}/feed', id: 'watchFeed', tag: 'watch', params: ['id'], responses: ['ok', 'notFound'] },
    { method: 'get', path: '/v1/watch/{id}/feed.atom', id: 'watchFeedAtom', tag: 'watch', params: ['id'], responses: ['ok', 'notFound'] },
    { method: 'get', path: '/v1/status', id: 'networkStatus', tag: 'network', responses: ['ok', 'unavailable'] },
    { method: 'get', path: '/v1/stats', id: 'usageStats', tag: 'network', responses: ['ok', 'unavailable'] },
    { method: 'post', path: '/mcp', id: 'mcp', tag: 'agents', body: rpcBody, responses: ['ok', 'bad'] },
    { method: 'get', path: '/v1/i18n/{locale}', id: 'messages', tag: 'meta', params: ['locale'], responses: ['ok', 'notFound'] },
    { method: 'get', path: '/openapi.json', id: 'openApi', tag: 'meta', responses: ['ok'] },
  ];
}

const ERROR_REF = { $ref: '#/components/schemas/Error' };
/** Successful answers that are not JSON. */
const OK_TYPE: Record<string, string> = { watchFeedAtom: 'application/atom+xml', tokenBadge: 'image/svg+xml' };

export function buildOpenApi(config: Config, t: Translate, version: string): Record<string, unknown> {
  const ops = operations(config);
  const paths: Record<string, Record<string, unknown>> = {};
  // Values some descriptions quote: the badge's embed snippet (site origin, cache, report age) and the MCP tool count.
  const keys = config.limits.keys;
  const vars = { origin: config.share.origin, seconds: config.limits.badge.cacheSeconds, hours: config.limits.badge.maxReportAgeHours, tools: TOOLS.length, minutes: Math.ceil(keys.challengeSeconds / 60), header: keys.header };
  for (const op of ops) {
    const limitText = op.limit && ('perMinute' in op.limit ? t('api.openapi.limitPerMinute', { n: op.limit.perMinute }) : t('api.openapi.limitPerDay', { n: op.limit.perDay }));
    const description = [t(`api.openapi.ops.${op.id}.description`, vars), limitText].filter(Boolean).join(' ');
    const parameters = [...(op.params ?? []), 'lang' as const].map((p) =>
      p === 'lang'
        ? { name: 'lang', in: 'query', required: false, description: t('api.openapi.params.lang'), schema: { type: 'string', enum: Object.keys(config.i18n) } }
        : { name: p, in: PARAM_IN[p], required: PARAM_IN[p] === 'path', description: t(`api.openapi.params.${p}`), schema: PARAM_SCHEMA[p] },
    );
    const responses: Record<string, unknown> = {};
    for (const r of op.responses) {
      const code = CODES[r];
      const text = t(`api.openapi.responses.${r}`);
      const prev = responses[code] as { description: string } | undefined;
      if (prev) {
        prev.description += ' / ' + text;
        continue;
      }
      const ok = r === 'ok' || r === 'created' || r === 'keyCreated';
      const type = (ok && OK_TYPE[op.id]) || 'application/json';
      responses[code] = r === 'deleted' ? { description: text } : { description: text, content: { [type]: { schema: ok ? { type: type === 'application/json' ? 'object' : 'string' } : ERROR_REF } } };
    }
    paths[op.path] ??= {};
    paths[op.path]![op.method] = {
      operationId: op.id,
      tags: [op.tag],
      summary: t(`api.openapi.ops.${op.id}.summary`),
      description,
      parameters,
      ...(op.body ? { requestBody: { required: true, content: { 'application/json': { schema: op.body } } } } : {}),
      ...(op.method === 'delete' ? { security: [{ deleteToken: [] }] } : {}),
      // A per-IP limit is multiplied by the plan of an API key sent with the request; without one it applies as listed.
      ...(op.limit && keys.enabled ? { security: [{}, { apiKey: [] }] } : {}),
      ...(op.limit ? { 'x-rate-limit': op.limit } : {}),
      responses,
    };
  }
  const l = config.limits;
  return {
    openapi: '3.1.0',
    info: { title: t('api.openapi.title'), version, description: t('api.openapi.description', { header: l.keys.header }), license: { name: 'MIT', identifier: 'MIT' } },
    servers: [{ url: '/' }],
    tags: [...new Set(ops.map((o) => o.tag))].map((name) => ({ name, description: t(`api.openapi.tags.${name}`) })),
    paths,
    components: {
      schemas: {
        Error: { type: 'object', required: ['error', 'message'], properties: { error: { type: 'string' }, message: { type: 'string' } } },
      },
      securitySchemes: {
        deleteToken: { type: 'http', scheme: 'bearer', description: t('api.openapi.deleteToken') },
        apiKey: { type: 'apiKey', in: 'header', name: l.keys.header, description: t('api.openapi.apiKey') },
      },
    },
    'x-kawal': {
      chainId: config.mainnet.chainId,
      limits: {
        simulateTimeoutSeconds: Math.round(l.simulate.timeoutMs / 1000),
        simulateMaxDataBytes: l.simulate.maxDataBytes,
        swapMaxAmountWei: l.swap.maxAmountWei,
        swapDefaultSlipBps: l.swap.slipBps,
        watchFeedItems: l.watch.feedItems,
        watchRetentionDays: l.watch.retentionDays,
        oracleMaxAgeSeconds: l.swap.maxOracleAgeSeconds,
      },
      mcp: { path: '/mcp', tools: TOOLS.map((tool) => tool.name), companion: config.mainnet.walletMcp },
    },
  };
}

export function registerOpenApi(app: FastifyInstance, config: Config, version: string): void {
  const handler = async (req: { t: Translate }, reply: { headers: (h: Record<string, string>) => unknown }) => {
    reply.headers({ 'access-control-allow-origin': '*', 'cache-control': 'no-cache' });
    return buildOpenApi(config, req.t, version);
  };
  app.get('/openapi.json', handler);
  app.get('/v1/openapi.json', handler);
}
