// Shared `:owner` path parameter for read pages: an address or a registered `label.<tld>` name (display only;
// the name is resolved through the registry's read function and never written). Sends the 400/429/404 itself
// and returns null, or returns the lower-case address and the name that was asked for.
import type { FastifyReply, FastifyRequest } from 'fastify';
import { nameLabel } from '../approvals/names.js';
import type { RateLimiter } from '../http/rate-limit.js';

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export interface OwnerParam {
  address: string;
  name: string | null;
}

export async function ownerParam(
  req: FastifyRequest,
  reply: FastifyReply,
  opts: { tld: string; limiter: RateLimiter; limitedKey: string; resolve: (label: string) => Promise<string | null> },
): Promise<OwnerParam | null> {
  const { owner: raw } = req.params as { owner: string };
  const label = ADDRESS.test(raw) ? null : nameLabel(raw, opts.tld);
  if (!ADDRESS.test(raw) && label === null) {
    await reply.code(400).send({ error: 'invalid_request', message: req.t('errors.invalidOwner', { tld: opts.tld }) });
    return null;
  }
  const wait = opts.limiter.take(req.clientIp, req.limitsTimes);
  if (wait > 0) {
    await reply.code(429).header('retry-after', String(wait)).send({ error: 'rate_limited', message: req.t(opts.limitedKey, { seconds: wait }) });
    return null;
  }
  if (label === null) return { address: raw.toLowerCase(), name: null };
  const found = await opts.resolve(label);
  if (!found) {
    await reply.code(404).send({ error: 'name_not_found', message: req.t('errors.nameNotFound', { name: `${label}.${opts.tld}` }) });
    return null;
  }
  return { address: found, name: `${label}.${opts.tld}` };
}
