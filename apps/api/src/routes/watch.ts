// Watch subscriptions without accounts (PRD 4.8, 4.10): POST /v1/watch creates one (address or name.qie,
// optional HTTPS webhook) and returns the delete token, and the webhook secret, once. DELETE /v1/watch/:id
// takes the token as `authorization: Bearer <token>`. Feeds: GET /v1/watch/:id/feed[.atom] and the
// market-wide GET /v1/watch/global/feed[.atom]. At most `subscriptionsPerIpPerDay` per client IP.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from '../config.js';
import { nameLabel } from '../approvals/names.js';
import { atom, feedItems } from '../watch/feed.js';
import { checkWebhookUrl, type Resolver } from '../watch/ssrf.js';
import type { AlertRow, WatchStore } from '../watch/store.js';

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const ID = /^[A-Za-z0-9_-]{16}$/;

export interface WatchDeps {
  store: WatchStore;
  /** label (without the TLD) → owner address, or null when not registered. */
  resolve?: (label: string) => Promise<string | null>;
  /** DNS for webhook checks; tests pass a fixed table. */
  dns?: Resolver;
}

export function registerWatch(app: FastifyInstance, deps: WatchDeps, config: Config): void {
  const lim = config.limits.watch;
  const tld = config.mainnet.names.tld;
  const explorer = config.mainnet.explorer.url;
  const bad = (reply: FastifyReply, code: number, error: string, message: string) => reply.code(code).send({ error, message });

  app.post('/v1/watch', async (req, reply) => {
    const body = (req.body ?? {}) as { address?: unknown; webhook?: unknown };
    const raw = typeof body.address === 'string' ? body.address.trim() : '';
    const label = ADDRESS.test(raw) ? null : nameLabel(raw, tld);
    let address = ADDRESS.test(raw) ? raw.toLowerCase() : null;
    if (label !== null && deps.resolve) address = await deps.resolve(label);
    if (!address) return bad(reply, 400, 'invalid_address', req.t('watch.errors.address', { tld }));

    let webhook: string | null = null;
    if (body.webhook !== undefined && body.webhook !== null && body.webhook !== '') {
      const check = typeof body.webhook === 'string' && body.webhook.length <= 2048 ? await checkWebhookUrl(body.webhook.trim(), lim.webhook.ports, deps.dns) : ({ ok: false, reason: 'invalid' } as const);
      if (!check.ok) return bad(reply, 400, 'invalid_webhook', req.t(`watch.errors.webhook.${check.reason}`, { ports: lim.webhook.ports.join(', ') }));
      webhook = check.url.href;
    }
    if (deps.store.createdToday(req.clientIp) >= lim.subscriptionsPerIpPerDay * req.limitsTimes) {
      return reply.code(429).header('retry-after', '86400').send({ error: 'rate_limited', message: req.t('watch.errors.daily', { limit: lim.subscriptionsPerIpPerDay * req.limitsTimes }) });
    }
    if (deps.store.count() >= lim.maxSubscriptions) return bad(reply, 503, 'full', req.t('watch.errors.full'));

    const sub = deps.store.create({ address, webhook, locale: req.locale, ip: req.clientIp });
    return reply.code(201).send({
      id: sub.id,
      address: sub.address,
      name: label === null ? null : `${label}.${tld}`,
      token: sub.token,
      webhook: webhook ? { url: webhook, secret: sub.webhookSecret, signature: 'x-kawal-signature: t=<unix>,v1=hex(hmac_sha256(secret, t + "." + body))' } : null,
      feeds: { json: `/v1/watch/${sub.id}/feed`, atom: `/v1/watch/${sub.id}/feed.atom` },
    });
  });

  app.delete('/v1/watch/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const auth = /^Bearer ([A-Za-z0-9_-]{8,128})$/.exec(req.headers.authorization ?? '');
    if (!ID.test(id) || !auth?.[1] || !deps.store.remove(id, auth[1])) return bad(reply, 404, 'not_found', req.t('watch.errors.token'));
    return reply.code(204).send();
  });

  const sendFeed = (req: FastifyRequest, reply: FastifyReply, rows: AlertRow[], title: string, id: string, format: 'json' | 'atom') => {
    reply.header('access-control-allow-origin', '*').header('cache-control', 'no-store');
    const items = feedItems(rows, req.t, explorer);
    if (format === 'json') return { id, title, items };
    const self = `${req.protocol}://${req.host}${req.url.split('?')[0]}`;
    return reply.type('application/atom+xml; charset=utf-8').send(atom({ id: `urn:kawal:${id}`, title, self, updated: rows[0]?.created ?? 0, items }));
  };

  app.get('/v1/watch/:id/:feed', async (req, reply) => {
    const { id, feed } = req.params as { id: string; feed: string };
    const format = feed === 'feed' ? 'json' : feed === 'feed.atom' ? 'atom' : null;
    if (!format) return bad(reply, 404, 'not_found', req.t('errors.notFound'));
    if (id === 'global') return sendFeed(req, reply, deps.store.feed(null, lim.feedItems), req.t('watch.globalTitle'), 'global', format);
    const sub = ID.test(id) ? deps.store.get(id) : null;
    if (!sub) return bad(reply, 404, 'not_found', req.t('errors.notFound'));
    return sendFeed(req, reply, deps.store.feed(sub.id, lim.feedItems), req.t('watch.feedTitle', { address: sub.address }), sub.id, format);
  });
}
