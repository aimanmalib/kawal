// Webhook delivery (PRD 4.8): a JSON POST signed with HMAC-SHA256 over "<timestamp>.<body>" using the
// subscription's secret, sent as `x-kawal-signature: t=<unix seconds>,v1=<hex>`. Any 2xx is delivered;
// anything else is retried on the configured schedule up to `attempts`. Redirects are not followed.
import { createHmac } from 'node:crypto';
import { request } from 'node:https';
import { guardedLookup, type Resolver, systemResolver } from './ssrf.js';

export function sign(secret: string, timestamp: number, body: string): string {
  return `t=${timestamp},v1=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

export type Poster = (url: string, body: string, headers: Record<string, string>, timeoutMs: number) => Promise<number>;

/** POST over HTTPS through the SSRF-guarded lookup; resolves to the status code, rejects on network errors. */
export function httpsPoster(resolve: Resolver = systemResolver): Poster {
  const lookup = guardedLookup(resolve);
  return (url, body, headers, timeoutMs) =>
    new Promise((ok, fail) => {
      const req = request(url, { method: 'POST', headers: { ...headers, 'content-length': Buffer.byteLength(body) }, lookup: lookup as never, timeout: timeoutMs }, (res) => {
        res.resume();
        ok(res.statusCode ?? 0);
      });
      req.on('timeout', () => req.destroy(new Error('webhook timed out')));
      req.on('error', fail);
      req.end(body);
    });
}

export async function deliver(post: Poster, url: string, secret: string, body: string, timeoutMs: number, now = Date.now()): Promise<boolean> {
  const t = Math.floor(now / 1000);
  try {
    const status = await post(url, body, { 'content-type': 'application/json', 'user-agent': 'kawal-watch', 'x-kawal-signature': sign(secret, t, body) }, timeoutMs);
    return status >= 200 && status < 300;
  } catch {
    return false;
  }
}
