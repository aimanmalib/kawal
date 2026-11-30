// GET /v1/tx/:hash — a transaction that already happened on QIE mainnet, decoded (PRD 3.1 module 12).
// Limited to `txLookup.perMinutePerIp`; an unknown hash answers 404, an unreachable node 503.
import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.js';
import { RateLimiter } from '../http/rate-limit.js';
import type { TxLookupService } from '../receipt/service.js';

export const TX_HASH = /^0x[0-9a-fA-F]{64}$/;

export function registerTxLookup(app: FastifyInstance, service: Pick<TxLookupService, 'get'>, config: Config): void {
  const lim = config.limits.txLookup;
  const limiter = new RateLimiter(lim.perMinutePerIp, 60_000, config.limits.rateLimit.maxTrackedIps);

  app.get('/v1/tx/:hash', async (req, reply) => {
    reply.header('access-control-allow-origin', '*');
    const { hash } = req.params as { hash: string };
    if (!TX_HASH.test(hash)) return reply.code(400).send({ error: 'invalid_request', message: req.t('errors.invalidHash') });
    const wait = limiter.take(req.clientIp, req.limitsTimes);
    if (wait > 0) {
      return reply.code(429).header('retry-after', String(wait)).send({ error: 'rate_limited', message: req.t('errors.txLimited', { seconds: wait }) });
    }
    try {
      const record = await service.get(hash);
      if (!record) return reply.code(404).send({ error: 'tx_not_found', message: req.t('errors.txNotFound') });
      return record;
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'tx lookup failed');
      return reply.code(503).header('retry-after', '10').send({ error: 'upstream_unavailable', message: req.t('errors.upstreamUnavailable') });
    }
  });
}
