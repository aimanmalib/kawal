// Fastify application. Routes are added per slice; this file wires config, i18n and the preview pool.
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.js';
import { createI18n, type I18n, type Translate } from './i18n.js';
import type { PreviewService } from './engine/service.js';
import { registerSimulate } from './routes/simulate.js';
import { registerToken } from './routes/token.js';
import { registerSwap } from './routes/swap.js';
import { registerApprovals, type ApprovalsDeps } from './routes/approvals.js';
import { registerWatch, type WatchDeps } from './routes/watch.js';
import { registerLend, type LendDeps } from './routes/lend.js';
import { registerPlans, type PlansDeps } from './routes/plans.js';
import { registerKeyHeader, registerKeys, type KeysDeps } from './routes/keys.js';
import { registerPayHeader, type PayDeps } from './plans/pay-per-call.js';
import { registerTxLookup } from './routes/receipt.js';
import type { TxLookupService } from './receipt/service.js';
import type { QuoteService } from './swap/quote.js';
import { registerStatus, type StatusDeps } from './routes/status.js';
import { registerBadge } from './routes/badge.js';
import { registerUsageCounter } from './stats/count.js';
import type { UsageStore } from './stats/usage.js';
import { clientIpResolver } from './http/client-ip.js';
import { registerWeb, type WebOptions } from './http/web.js';
import { registerOpenApi } from './http/openapi.js';
import { registerMcp } from './mcp/server.js';
import type { AttestationIndex } from './token/attestations.js';
import type { TokenService } from './token/service.js';
import { JobTimeoutError, PoolBusyError, PoolUnavailableError, UpstreamUnavailableError, type AnvilPool } from './engine/pool.js';

declare module 'fastify' {
  interface FastifyRequest {
    t: Translate;
    locale: string;
    /** Client address for rate limits (the CDN's client header when the peer is the CDN). */
    clientIp: string;
    /** What every per-IP limit is multiplied by: a live API key's plan `limitsTimes` (decision 0073), otherwise 1. */
    limitsTimes: number;
  }
}

export interface AppDeps {
  config: Config;
  pool?: Pick<AnvilPool, 'stats'>;
  service?: PreviewService;
  tokens?: TokenService;
  /** KawalAttest's Attested events: /v1/token and /v1/tokens show each token's latest on-chain verdict. */
  attestations?: AttestationIndex;
  /** Guarded swap quotes; /v1/swap/* answers 404 without it or without a router address in config. */
  quotes?: QuoteService;
  /** GET /v1/approvals/:owner; absent = 404. */
  approvals?: ApprovalsDeps;
  /** /v1/watch*; absent = 404. */
  watch?: WatchDeps;
  /** GET /v1/lend/:owner; absent = 404. */
  lend?: LendDeps;
  /** GET /v1/plans/:owner (decision 0069); absent = 404. GET /v1/plans, the catalog, is always served. */
  plans?: PlansDeps;
  /** API keys for paid plans (decision 0073): the key header, and with `plans` the /v1/keys routes; absent = no keys. */
  keys?: KeysDeps;
  /** Pay per call (decision 0075): the transfer reader and the store of paid transfers; absent = no payments. */
  payments?: PayDeps;
  /** GET /v1/tx/:hash; absent = 404. */
  txLookup?: Pick<TxLookupService, 'get'>;
  /** GET /v1/status and /v1/stats; absent = 404. */
  status?: StatusDeps;
  /** Usage counters for /v1/stats; absent = nothing is counted. */
  usage?: Pick<UsageStore, 'bump' | 'sawToken'>;
  version?: string;
  logger?: boolean;
  /** Fastify trustProxy: address or CIDR list of the reverse proxy, so rate limits see the client IP. */
  trustProxy?: boolean | string;
  /** Built web app to serve; omitted in tests that only exercise the API. */
  web?: Pick<WebOptions, 'dir' | 'commit' | 'tag'>;
}

export function buildApp({ config, pool, service, tokens, attestations, quotes, approvals, watch, lend, plans, keys, payments, txLookup, status, usage, version = 'dev', logger = false, trustProxy = false, web }: AppDeps): FastifyInstance {
  const app = Fastify({ logger, trustProxy, bodyLimit: config.limits.simulate.maxDataBytes * 2 + 4096 });
  const i18n: I18n = createI18n(config.i18n);

  app.decorateRequest('t', null as unknown as Translate);
  app.decorateRequest('locale', '');
  app.decorateRequest('clientIp', '');
  app.decorateRequest('limitsTimes', 1);
  const clientIp = clientIpResolver({ trustedRanges: config.limits.proxy.cloudflareRanges, header: config.limits.proxy.clientIpHeader });
  app.addHook('onRequest', async (req) => {
    const query = req.query as { lang?: string } | undefined;
    req.locale = i18n.pick(query?.lang, req.headers['accept-language']);
    req.t = i18n.translator(req.locale);
    req.clientIp = clientIp(req);
  });
  if (usage) registerUsageCounter(app, usage, config.limits.stats, config.mainnet.kawal.internalWallets);
  const keysOn = keys !== undefined && config.limits.keys.enabled;
  if (keysOn) registerKeyHeader(app, keys, config);
  if (payments && config.limits.perCall.enabled) registerPayHeader(app, payments, config);

  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    if (err instanceof PoolBusyError) {
      return reply.code(429).header('retry-after', '5').send({ error: 'queue_full', message: req.t('errors.queueFull') });
    }
    if (err instanceof JobTimeoutError) {
      const seconds = Math.round(config.limits.simulate.timeoutMs / 1000);
      return reply.code(504).send({ error: 'timeout', message: req.t('errors.timeout', { seconds }) });
    }
    if (err instanceof UpstreamUnavailableError) {
      return reply.code(503).header('retry-after', '5').send({ error: 'upstream_unavailable', message: req.t('errors.upstreamUnavailable') });
    }
    if (err instanceof PoolUnavailableError) {
      return reply.code(503).send({ error: 'pool_unavailable', message: req.t('errors.poolUnavailable') });
    }
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
    if (status === 500) req.log.error(err);
    const message = status === 500 ? req.t('errors.internal') : err.message;
    return reply.code(status).send({ error: status === 500 ? 'internal' : 'bad_request', message });
  });

  app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: 'not_found', message: req.t('errors.notFound') }));

  app.get('/healthz', async () => ({
    ok: true,
    version,
    chainId: config.mainnet.chainId,
    pool: pool?.stats() ?? null,
  }));

  app.get('/v1/i18n/:locale', async (req, reply) => {
    const { locale } = req.params as { locale: string };
    const messages = config.i18n[locale];
    if (!messages) return reply.code(404).send({ error: 'not_found', message: req.t('errors.notFound') });
    return { locale, locales: i18n.locales, messages };
  });

  if (service) registerSimulate(app, service, config.limits);
  if (tokens) registerToken(app, tokens, config.limits, attestations);
  registerBadge(app, tokens, config);
  registerSwap(app, quotes, config);
  if (approvals) registerApprovals(app, approvals, config);
  if (watch) registerWatch(app, watch, config);
  if (lend) registerLend(app, lend, config);
  registerPlans(app, plans, config);
  if (keysOn && plans) registerKeys(app, keys, plans.service, config);
  if (txLookup) registerTxLookup(app, txLookup, config);
  if (status) registerStatus(app, status, config);
  registerOpenApi(app, config, version);
  registerMcp(app, config, version);
  if (web) {
    const page = { pages: config.pages, explorer: config.mainnet.explorer.url, kawal: config.mainnet.kawal, symbol: config.mainnet.tokens[config.pricing.token]?.symbol ?? '' };
    registerWeb(app, { ...web, ...config.limits.web, share: config.share, defaultLocale: i18n.defaultLocale, page });
  }

  return app;
}
