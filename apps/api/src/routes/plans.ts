// GET /v1/plans and GET /v1/plans/:owner (decision 0069). The list is config (config/pricing.json worded in the
// caller's language, the token, the treasury and the KawalPlans address, null until it is deployed). The account
// read takes an address or a `label.qie` name, is limited to `plans.perMinutePerIp`, answers `deployed: false`
// until config/mainnet.json names KawalPlans, and 503 when the contract cannot be read.
import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.js';
import { RateLimiter } from '../http/rate-limit.js';
import { plansCatalog } from '../plans/catalog.js';
import type { PlansService } from '../plans/service.js';
import { ownerParam } from './owner.js';

export interface PlansDeps {
  service: Pick<PlansService, 'get'>;
  resolve: (label: string) => Promise<string | null>;
}

/** The catalog is config only, so it is always served (the MCP tool kawal_plans reads it); the account read needs `deps`. */
export function registerPlans(app: FastifyInstance, deps: PlansDeps | undefined, config: Config): void {
  app.get('/v1/plans', async (req, reply) => {
    reply.header('access-control-allow-origin', '*');
    return plansCatalog(config, req.t);
  });
  if (!deps) return;
  const limiter = new RateLimiter(config.limits.plans.perMinutePerIp, 60_000, config.limits.rateLimit.maxTrackedIps);
  const opts = { tld: config.mainnet.names.tld, limiter, limitedKey: 'errors.plansLimited', resolve: deps.resolve };
  const deployed = config.mainnet.kawal.plans !== null;

  app.get('/v1/plans/:owner', async (req, reply) => {
    reply.header('access-control-allow-origin', '*');
    const owner = await ownerParam(req, reply, opts);
    if (!owner) return reply;
    if (!deployed) return { deployed: false, account: owner.address, name: owner.name };
    try {
      return { deployed: true, ...(await deps.service.get(owner.address)), name: owner.name };
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'plans read failed');
      return reply.code(503).header('retry-after', '30').send({ error: 'plans_unavailable', message: req.t('errors.plansUnavailable') });
    }
  });
}
