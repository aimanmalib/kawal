// GET /v1/approvals/:owner — `owner` is an address or a `label.qie` name (PRD 4.7). Warning titles are worded
// in the caller's language; the report itself stays language-neutral. Limited to `approvals.perMinutePerIp`.
import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.js';
import { ExplorerLogsError } from '../approvals/logs.js';
import type { ApprovalService } from '../approvals/service.js';
import { RateLimiter } from '../http/rate-limit.js';
import { ownerParam } from './owner.js';
import { withWarningText } from './simulate.js';

export interface ApprovalsDeps {
  service: ApprovalService;
  resolve: (label: string) => Promise<string | null>;
}

export function registerApprovals(app: FastifyInstance, deps: ApprovalsDeps, config: Config): void {
  const { approvals: lim, rateLimit } = config.limits;
  const limiter = new RateLimiter(lim.perMinutePerIp, 60_000, rateLimit.maxTrackedIps);
  const opts = { tld: config.mainnet.names.tld, limiter, limitedKey: 'errors.approvalsLimited', resolve: deps.resolve };

  app.get('/v1/approvals/:owner', async (req, reply) => {
    reply.header('access-control-allow-origin', '*');
    const owner = await ownerParam(req, reply, opts);
    if (!owner) return reply;
    try {
      const report = await deps.service.list(owner.address);
      return { ...report, name: owner.name, items: report.items.map((i) => withWarningText(i, req.t)) };
    } catch (err) {
      if (err instanceof ExplorerLogsError) return reply.code(503).header('retry-after', '30').send({ error: 'explorer_unavailable', message: req.t('errors.explorerUnavailable') });
      throw err;
    }
  });
}
