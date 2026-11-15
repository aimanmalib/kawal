// GET /v1/approvals/:owner — `owner` is an address or a `label.qie` name (PRD 4.7). Warning titles are worded
// in the caller's language; the report itself stays language-neutral. Limited to `approvals.perMinutePerIp`.
import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.js';
import { ExplorerLogsError } from '../approvals/logs.js';
import { nameLabel } from '../approvals/names.js';
import type { ApprovalService } from '../approvals/service.js';
import { RateLimiter } from '../http/rate-limit.js';
import { withWarningText } from './simulate.js';

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export interface ApprovalsDeps {
  service: ApprovalService;
  resolve: (label: string) => Promise<string | null>;
}

export function registerApprovals(app: FastifyInstance, deps: ApprovalsDeps, config: Config): void {
  const { approvals: lim, rateLimit } = config.limits;
  const tld = config.mainnet.names.tld;
  const limiter = new RateLimiter(lim.perMinutePerIp, 60_000, rateLimit.maxTrackedIps);

  app.get('/v1/approvals/:owner', async (req, reply) => {
    reply.header('access-control-allow-origin', '*');
    const { owner: raw } = req.params as { owner: string };
    const label = ADDRESS.test(raw) ? null : nameLabel(raw, tld);
    if (!ADDRESS.test(raw) && label === null) {
      return reply.code(400).send({ error: 'invalid_request', message: req.t('errors.invalidOwner', { tld }) });
    }
    const wait = limiter.take(req.clientIp);
    if (wait > 0) return reply.code(429).header('retry-after', String(wait)).send({ error: 'rate_limited', message: req.t('errors.approvalsLimited', { seconds: wait }) });
    let owner = raw.toLowerCase();
    if (label !== null) {
      const found = await deps.resolve(label);
      if (!found) return reply.code(404).send({ error: 'name_not_found', message: req.t('errors.nameNotFound', { name: `${label}.${tld}` }) });
      owner = found;
    }
    try {
      const report = await deps.service.list(owner);
      return {
        ...report,
        name: label === null ? null : `${label}.${tld}`,
        items: report.items.map((i) => withWarningText(i, req.t)),
      };
    } catch (err) {
      if (err instanceof ExplorerLogsError) return reply.code(503).header('retry-after', '30').send({ error: 'explorer_unavailable', message: req.t('errors.explorerUnavailable') });
      throw err;
    }
  });
}
