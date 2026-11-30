// GET /badge/token/<address>.svg (decision 0070): Kawal's verdict on a token as a small SVG that other sites embed,
// linked to the token page. A badge is fetched on every view of the page that shows it, so it never starts a check: it
// shows the last report Kawal already holds (the token cache, or the board kept on disk), and grey when there is none
// or it is older than `badge.maxReportAgeHours`. Its language comes from `?lang=` only, never from the viewer's
// Accept-Language, so a badge a cache keeps is the same for every viewer.
import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.js';
import { createI18n } from '../i18n.js';
import { badgeSvg, type BadgeTone } from '../badge/svg.js';
import type { TokenService } from '../token/service.js';

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const TONE: Record<number, BadgeTone> = { 1: 'ok', 2: 'caution', 3: 'danger' };

export function registerBadge(app: FastifyInstance, tokens: Pick<TokenService, 'lastReport'> | undefined, config: Config): void {
  const i18n = createI18n(config.i18n);
  const { cacheSeconds, maxReportAgeHours } = config.limits.badge;

  app.get('/badge/token/:address.svg', async (req, reply) => {
    const t = i18n.translator(i18n.pick((req.query as { lang?: string }).lang, null));
    const { address } = req.params as { address: string };
    if (!ADDRESS.test(address)) return reply.code(400).send({ error: 'invalid_request', message: t('errors.invalidAddress') });
    const report = tokens?.lastReport(address) ?? null;
    const current = report && Date.now() - report.checkedAt <= maxReportAgeHours * 3_600_000 ? report : null;
    const label = t('app.name');
    const value = current ? t(`api.badge.verdict.${current.verdict}`) : t(report ? 'api.badge.stale' : 'api.badge.none');
    const title = current
      ? t('api.badge.checked', { label, verdict: value, block: current.block, date: new Date(current.checkedAt).toISOString().slice(0, 10) })
      : `${label}: ${value}`;
    return reply
      .headers({
        'content-type': 'image/svg+xml; charset=utf-8',
        'cache-control': `public, max-age=${cacheSeconds}`,
        'access-control-allow-origin': '*',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'",
      })
      .send(badgeSvg({ label, value, title, tone: current ? (TONE[current.verdict] ?? 'unknown') : 'unknown' }));
  });
}
