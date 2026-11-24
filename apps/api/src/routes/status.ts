// GET /v1/status (network facts) and GET /v1/stats (real use, K16). Both are cached server side and open to
// any origin; a reading that fails answers 503 rather than a guess.
import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.js';
import { applyExclusions } from '../stats/exclude.js';
import type { SwapCounter } from '../stats/swaps.js';
import type { UsageStore } from '../stats/usage.js';
import type { StatusService } from '../status/status.js';

export interface StatusDeps {
  status: Pick<StatusService, 'get'>;
  usage: Pick<UsageStore, 'summary'>;
  swaps: Pick<SwapCounter, 'read'>;
  now?: () => number;
}

export function registerStatus(app: FastifyInstance, deps: StatusDeps, config: Config): void {
  const lim = config.limits.stats;
  const now = deps.now ?? Date.now;
  let cached: { at: number; body: unknown } | null = null;

  app.get('/v1/status', async (req, reply) => {
    reply.header('access-control-allow-origin', '*');
    try {
      return await deps.status.get();
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'status read failed');
      return reply.code(503).header('retry-after', '30').send({ error: 'status_unavailable', message: req.t('errors.statusUnavailable') });
    }
  });

  app.get('/v1/stats', async (req, reply) => {
    reply.header('access-control-allow-origin', '*');
    if (cached && now() - cached.at < lim.cacheSeconds * 1000) return cached.body;
    const counters = [...new Set(Object.values(lim.count))];
    const fromDay = new Date(now() - (lim.days - 1) * 86_400_000).toISOString().slice(0, 10);
    const usage = applyExclusions(deps.usage.summary(), lim.excluded, counters, fromDay);
    // The router may be unreadable (RPC down); the request counters are still answered.
    const swaps = await deps.swaps.read().then(
      (s) => (s ? { deployed: true as const, ...s } : { deployed: false as const }),
      () => null,
    );
    const body = {
      generatedAt: now(),
      since: usage.since,
      counters: usage.counters,
      uniqueTokens: usage.uniqueTokens,
      daily: usage.daily,
      days: lim.days,
      swaps,
      excluded: usage.excluded,
      excludes: { internalRanges: lim.internalRanges, internalHeader: lim.internalHeader, internalWallets: config.mainnet.kawal.internalWallets },
    };
    if (swaps !== null) cached = { at: now(), body };
    return body;
  });
}
