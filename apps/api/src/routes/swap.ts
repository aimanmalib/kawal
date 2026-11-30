// GET /v1/swap/config and POST /v1/swap/quote (PRD 4.10). Both answer 404 `swap_unavailable` while
// config/mainnet.json has no `kawal.router` or limits.json `swap.enabled` is false: that is how /swap stays
// hidden before the router is on mainnet and how it is closed if the router ever needs replacing.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Config } from '../config.js';
import { RateLimiter } from '../http/rate-limit.js';
import { SwapRouteError, type QuoteService } from '../swap/quote.js';
import { withWarningText } from './simulate.js';

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'must be a 20-byte hex address');

export function swapRouter(config: Config): string | null {
  return config.limits.swap.enabled ? (config.mainnet.kawal.router) : null;
}

/** Body of POST /v1/swap/quote; also the source of its OpenAPI schema. */
export function swapQuoteBody(config: Config) {
  const max = BigInt(config.limits.swap.maxAmountWei);
  return z.object({
    from: address,
    tokenOut: address,
    amountIn: z
      .string()
      .regex(/^[0-9]{1,78}$/, 'must be a decimal integer string (wei)')
      .transform((v) => BigInt(v))
      .refine((v) => v > 0n, 'must be more than zero')
      .refine((v) => v <= max, `must be at most ${config.limits.swap.maxAmountWei} wei`),
  });
}

export function registerSwap(app: FastifyInstance, quotes: QuoteService | undefined, config: Config): void {
  const l = config.limits.swap;
  const router = swapRouter(config);
  const limiter = new RateLimiter(l.quotePerMinutePerIp, config.limits.rateLimit.windowMs, config.limits.rateLimit.maxTrackedIps);
  const body = swapQuoteBody(config);
  const tokens = l.tokens.flatMap((k) => {
    const t = config.mainnet.tokens[k];
    return t ? [{ address: t.address, symbol: t.symbol, decimals: t.decimals }] : [];
  });

  const unavailable = (t: (k: string) => string) => ({ error: 'swap_unavailable', message: t('errors.swapUnavailable') });

  app.get('/v1/swap/config', async (req, reply) => {
    reply.header('access-control-allow-origin', '*');
    if (!router || !quotes) return reply.code(404).send(unavailable(req.t));
    return { router, chainId: config.mainnet.chainId, maxAmountWei: l.maxAmountWei, staleAfterBlocks: config.rules.R16.maxBlocksBehind, tokens };
  });

  app.options('/v1/swap/quote', async (_req, reply) =>
    reply
      .header('access-control-allow-origin', '*')
      .header('access-control-allow-methods', 'POST, OPTIONS')
      .header('access-control-allow-headers', 'content-type')
      .code(204)
      .send(),
  );

  app.post('/v1/swap/quote', async (req, reply) => {
    reply.header('access-control-allow-origin', '*');
    if (!router || !quotes) return reply.code(404).send(unavailable(req.t));
    const wait = limiter.take(req.clientIp, req.limitsTimes);
    if (wait > 0) {
      return reply.code(429).header('retry-after', String(wait)).send({ error: 'rate_limited', message: req.t('errors.rateLimited', { seconds: wait }) });
    }
    const parsed = body.safeParse(req.body ?? {});
    if (!parsed.success) {
      const detail = parsed.error.issues.map((i) => `${i.path.join('.') || 'body'} ${i.message}`).join('; ');
      return reply.code(400).send({ error: 'invalid_request', message: req.t('errors.invalidRequest', { detail }) });
    }
    try {
      const q = await quotes.quote(parsed.data);
      return { ...q, staleAfterBlocks: config.rules.R16.maxBlocksBehind, preview: withWarningText(q.preview, req.t) };
    } catch (err) {
      if (err instanceof SwapRouteError) return reply.code(422).send({ error: 'no_route', message: req.t('errors.swapNoRoute') });
      throw err;
    }
  });
}
