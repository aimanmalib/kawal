// GET /v1/lend/:owner — QIELend position and health (PRD 4.9) for an address or `label.qie` name.
// Limited to `lend.perMinutePerIp`; an unreadable lending market answers 503 rather than a partial guess.
import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.js';
import { RateLimiter } from '../http/rate-limit.js';
import type { LendService } from '../lend/service.js';
import { ownerParam } from './owner.js';

export interface LendDeps {
  service: Pick<LendService, 'get'>;
  resolve: (label: string) => Promise<string | null>;
}

export function registerLend(app: FastifyInstance, deps: LendDeps, config: Config): void {
  const { lend: lim, rateLimit } = config.limits;
  const limiter = new RateLimiter(lim.perMinutePerIp, 60_000, rateLimit.maxTrackedIps);
  const slider = { minPct: lim.sliderMinPct, maxPct: lim.sliderMaxPct, stepPct: lim.sliderStepPct };
  const opts = { tld: config.mainnet.names.tld, limiter, limitedKey: 'errors.lendLimited', resolve: deps.resolve };

  app.get('/v1/lend/:owner', async (req, reply) => {
    reply.header('access-control-allow-origin', '*');
    const owner = await ownerParam(req, reply, opts);
    if (!owner) return reply;
    try {
      return { ...(await deps.service.get(owner.address)), name: owner.name, healthAlertBelow: config.limits.watch.lendHealthMin, slider };
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'lend read failed');
      return reply.code(503).header('retry-after', '30').send({ error: 'lend_unavailable', message: req.t('errors.lendUnavailable') });
    }
  });
}
