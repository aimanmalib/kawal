// API keys for paid plans (decision 0073). GET /v1/keys/challenge?account=0x… returns a Sign-In with Ethereum message
// for that account, valid `keys.challengeSeconds`. POST /v1/keys {account, message, signature} checks that the message
// is one this server wrote for that account and is fresh, verifies the EIP-191 signature, reads KawalPlans through the
// plans service, and for an active paid plan returns a new key once (only its SHA-256 is kept). Both routes share
// `keys.perMinutePerIp`. Any request whose `keys.header` carries a live key gets every per-IP limit multiplied by its
// plan's `limitsTimes`; an unknown or ended key answers 401, and a request without the header is unchanged.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { verifyMessage, type Hex } from 'viem';
import { z } from 'zod';
import type { Config } from '../config.js';
import { RateLimiter } from '../http/rate-limit.js';
import { createI18n } from '../i18n.js';
import { checkChallenge, createChallenge, type ChallengeOptions } from '../plans/key-challenge.js';
import type { KeyStore } from '../plans/key-store.js';
import type { PlansService } from '../plans/service.js';

export interface KeysDeps {
  store: Pick<KeyStore, 'issue' | 'find' | 'useNonce'>;
  /** HMAC key for the messages to sign (KAWAL_KEY_SECRET, else random per process). */
  secret: Buffer;
  now?: () => number;
}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export const keyBody = z.strictObject({
  account: z.string().regex(ADDRESS),
  message: z.string().min(1).max(2000),
  signature: z.string().regex(/^0x[0-9a-fA-F]{130}$/),
});

/** API error code → message key under errors.key. */
const WORDS = {
  bad_message: 'badMessage',
  wrong_account: 'wrongAccount',
  message_expired: 'messageExpired',
  bad_signature: 'badSignature',
  message_used: 'messageUsed',
  no_plan: 'noPlan',
} as const;

const when = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

/** Reads the key header on every request: sets req.limitsTimes, or answers 401 for a key that is unknown or has ended. */
export function registerKeyHeader(app: FastifyInstance, deps: KeysDeps, config: Config): void {
  const header = config.limits.keys.header;
  const now = deps.now ?? Date.now;
  app.addHook('onRequest', async (req, reply) => {
    const raw = req.headers[header];
    if (raw === undefined) return;
    const found = typeof raw === 'string' ? deps.store.find(raw.trim()) : null;
    if (!found) {
      reply.code(401).send({ error: 'invalid_key', message: req.t('errors.key.unknown', { header }) });
      return reply;
    }
    if (found.paidUntil * 1000 <= now()) {
      reply.code(401).send({ error: 'key_expired', message: req.t('errors.key.ended', { header, date: when(found.paidUntil) }) });
      return reply;
    }
    req.limitsTimes = config.pricing.plans[found.planId]?.limitsTimes ?? 1;
    reply.header('x-kawal-limits-times', String(req.limitsTimes));
  });
}

export function registerKeys(app: FastifyInstance, deps: KeysDeps, plans: Pick<PlansService, 'get'>, config: Config): void {
  const lim = config.limits.keys;
  const now = deps.now ?? Date.now;
  const limiter = new RateLimiter(lim.perMinutePerIp, 60_000, config.limits.rateLimit.maxTrackedIps, now);
  const i18n = createI18n(config.i18n);
  const statements = i18n.locales.map((l) => i18n.translator(l)('api.keys.statement'));
  const o: ChallengeOptions = { secret: deps.secret, origin: config.share.origin, chainId: config.mainnet.chainId, ttlSeconds: lim.challengeSeconds, now };
  const minutes = Math.ceil(lim.challengeSeconds / 60);
  const fail = (req: FastifyRequest, reply: FastifyReply, status: number, error: keyof typeof WORDS) =>
    reply.code(status).send({ error, message: req.t(`errors.key.${WORDS[error]}`, { minutes }) });
  const limited = (req: FastifyRequest, reply: FastifyReply): boolean => {
    const wait = limiter.take(req.clientIp, req.limitsTimes);
    if (wait === 0) return false;
    void reply.code(429).header('retry-after', String(wait)).send({ error: 'rate_limited', message: req.t('errors.key.limited', { seconds: wait }) });
    return true;
  };

  app.get('/v1/keys/challenge', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const { account } = req.query as { account?: unknown };
    if (typeof account !== 'string' || !ADDRESS.test(account)) return reply.code(400).send({ error: 'invalid_request', message: req.t('errors.key.invalidAccount') });
    if (limited(req, reply)) return reply;
    return createChallenge(o, account, req.t('api.keys.statement'));
  });

  app.post('/v1/keys', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    const body = keyBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'invalid_request', message: req.t('errors.key.invalidRequest') });
    if (limited(req, reply)) return reply;
    const { account, message, signature } = body.data;
    const check = checkChallenge(o, message, account, statements);
    if (!check.ok) return fail(req, reply, 401, check.error);
    const signed = await verifyMessage({ address: account as Hex, message, signature: signature as Hex }).catch(() => false);
    if (!signed) return fail(req, reply, 401, 'bad_signature');
    if (!config.mainnet.kawal.plans) return fail(req, reply, 403, 'no_plan');
    let read;
    try {
      read = await plans.get(account);
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'plans read failed');
      return reply.code(503).header('retry-after', '30').send({ error: 'plans_unavailable', message: req.t('errors.plansUnavailable') });
    }
    // The highest paid plan that is active now; the key ends when that plan does.
    const best = read.plans.filter((p) => p.active && p.paidUntil * 1000 > now()).at(-1);
    if (!best) return fail(req, reply, 403, 'no_plan');
    if (!deps.store.useNonce(check.nonce, check.expiresAt)) return fail(req, reply, 401, 'message_used');
    const key = deps.store.issue(account, best.planId, best.paidUntil);
    const plan = config.pricing.plans[best.planId]!;
    return reply.code(201).send({ key, header: lim.header, account: account.toLowerCase(), plan: plan.id, planId: best.planId, limitsTimes: plan.limitsTimes, paidUntil: best.paidUntil });
  });
}
