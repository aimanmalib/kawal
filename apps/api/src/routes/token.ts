// GET /v1/token/:address (PRD 4.6), GET /v1/token/:address/attestation (the on-chain verdict alone) and
// GET /v1/tokens (the board). `?fresh=1` skips the 30-minute cache
// and is limited to `tokenCheck.freshPerMinutePerIp` per IP. Verdict and reasons are worded in the
// caller's language; the report and its hash stay language-neutral. The board carries each token's stored
// reasons (no new check) and `reasonCounts`, the reasons counted over tokens other people listed.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Limits } from '../config.js';
import { RateLimiter } from '../http/rate-limit.js';
import type { Reason } from '../token/report.js';
import type { Attestation, AttestationIndex } from '../token/attestations.js';
import type { TokenService } from '../token/service.js';

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

function words(req: FastifyRequest, reasons: Reason[]) {
  return reasons.map((r) => ({ ...r, text: req.t(`token.reasons.${r.code}`, r.params) }));
}

/** The latest on-chain attestation of a token, with its verdict worded; null when there is none (yet). */
function attested(req: FastifyRequest, a: Attestation | null) {
  return a ? { ...a, verdictLabel: req.t(`token.verdict.${a.verdict}`) } : null;
}

export function registerToken(app: FastifyInstance, tokens: TokenService, limits: Limits, attestations?: AttestationIndex): void {
  const fresh = new RateLimiter(limits.tokenCheck.freshPerMinutePerIp, 60_000, limits.rateLimit.maxTrackedIps);
  const cors = { 'access-control-allow-origin': '*' };

  app.get('/v1/token/:address', async (req, reply) => {
    reply.headers(cors);
    const { address } = req.params as { address: string };
    if (!ADDRESS.test(address)) return reply.code(400).send({ error: 'invalid_request', message: req.t('errors.invalidAddress') });
    const wantFresh = (req.query as { fresh?: string }).fresh === '1';
    if (wantFresh) {
      const wait = fresh.take(req.clientIp, req.limitsTimes);
      if (wait > 0) {
        return reply.code(429).header('retry-after', String(wait)).send({ error: 'rate_limited', message: req.t('errors.freshLimited', { seconds: wait }) });
      }
    }
    const report = await tokens.check(address, wantFresh);
    const onChain = attestations?.enabled ? { attestation: attested(req, attestations.latest(address)) } : {};
    return { ...report, verdictLabel: req.t(`token.verdict.${report.verdict}`), reasons: words(req, report.reasons), ...onChain };
  });

  // The on-chain verdict alone, with no check run: what the MCP tool kawal_token_attestation answers. `readToBlock` is
  // null until the Attested events have been read to the chain head once, so a null attestation then means "not read yet".
  app.get('/v1/token/:address/attestation', async (req, reply) => {
    reply.headers(cors);
    const { address } = req.params as { address: string };
    if (!ADDRESS.test(address)) return reply.code(400).send({ error: 'invalid_request', message: req.t('errors.invalidAddress') });
    const on = attestations?.enabled ? attestations : null;
    return {
      token: address.toLowerCase(),
      ...(attestations?.source ?? { attest: null, attester: null }),
      readToBlock: on?.summary()?.toBlock ?? null,
      attestation: on ? attested(req, on.latest(address)) : null,
    };
  });

  app.get('/v1/tokens', async (req, reply) => {
    reply.headers(cors);
    const board = await tokens.list();
    const on = attestations?.enabled ? attestations : null;
    return {
      ...board,
      ...(on ? { attestations: on.summary() } : {}),
      tokens: board.tokens.map((t) => {
        const entry = t.report
          ? { ...t, report: { ...t.report, verdictLabel: req.t(`token.verdict.${t.report.verdict}`), reasons: words(req, t.report.reasons) } }
          : t;
        return on ? { ...entry, attested: attested(req, on.latest(t.token)) } : entry;
      }),
    };
  });
}
