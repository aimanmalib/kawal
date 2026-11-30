// POST /v1/simulate — body {from, to, data, value} (hex; value may also be a decimal string). Answers the
// preview (PRD 4.4) with `block` always present. Limited to `rateLimit.simulatePerMinutePerIp` per IP.
import type { FastifyInstance } from 'fastify';
import type { Translate } from '../i18n.js';
import type { Preview } from '../engine/preview.js';
import { z } from 'zod';
import type { Limits } from '../config.js';
import type { PreviewService } from '../engine/service.js';
import { LimitedUnavailableError } from '../engine/limited.js';
import { RateLimiter } from '../http/rate-limit.js';

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'must be a 20-byte hex address');
const quantity = z
  .union([z.string().regex(/^0x[0-9a-fA-F]{1,64}$/), z.string().regex(/^[0-9]{1,78}$/)], {
    error: 'must be a hex quantity (0x…) or a decimal integer string',
  })
  .transform((v) => BigInt(v));

export function simulateBody(maxDataBytes: number) {
  return z.object({
    from: address,
    to: address.nullable().optional(),
    data: z
      .string()
      .regex(/^0x([0-9a-fA-F]{2})*$/, 'must be 0x-prefixed hex with whole bytes')
      .max(2 + maxDataBytes * 2, `must be at most ${maxDataBytes} bytes`)
      .optional(),
    value: quantity.optional(),
    gas: quantity.optional(),
    assumeFunded: z.boolean().optional(),
  });
}

export function registerSimulate(app: FastifyInstance, service: PreviewService, limits: Limits): void {
  const schema = simulateBody(limits.simulate.maxDataBytes);
  const limiter = new RateLimiter(limits.rateLimit.simulatePerMinutePerIp, limits.rateLimit.windowMs, limits.rateLimit.maxTrackedIps);

  app.options('/v1/simulate', async (_req, reply) =>
    reply
      .header('access-control-allow-origin', '*')
      .header('access-control-allow-methods', 'POST, OPTIONS')
      .header('access-control-allow-headers', 'content-type')
      .code(204)
      .send(),
  );

  app.post('/v1/simulate', async (req, reply) => {
    reply.header('access-control-allow-origin', '*');
    const wait = limiter.take(req.clientIp, req.limitsTimes);
    if (wait > 0) {
      return reply.code(429).header('retry-after', String(wait)).send({ error: 'rate_limited', message: req.t('errors.rateLimited', { seconds: wait }) });
    }
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const detail = parsed.error.issues.map((i) => `${i.path.join('.') || 'body'} ${i.message}`).join('; ');
      return reply.code(400).send({ error: 'invalid_request', message: req.t('errors.invalidRequest', { detail }) });
    }
    const b = parsed.data;
    try {
      const preview = await service.simulate({
        from: b.from,
        to: b.to ?? null,
        data: b.data ?? '0x',
        value: b.value ?? 0n,
        ...(b.gas !== undefined ? { gas: b.gas } : {}),
        assumeFunded: b.assumeFunded ?? false,
      });
      return withWarningText(preview, req.t);
    } catch (err) {
      if (err instanceof LimitedUnavailableError) {
        return reply.code(503).send({ error: 'upstream_unavailable', message: req.t('errors.upstreamUnavailable') });
      }
      throw err;
    }
  });
}

/** Warnings are stored without text; each answer carries them in the caller's language. */
export function withWarningText<P extends Pick<Preview, 'warnings'>>(preview: P, t: Translate) {
  const warnings = preview.warnings.map((w) => ({
    ...w,
    levelLabel: t(`levels.${w.level}`),
    title: t(`rules.${w.id}.title`, w.params),
    detail: t(`rules.${w.id}.detail`, w.params),
  }));
  return { ...preview, warnings };
}
