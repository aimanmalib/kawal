// Counts public requests for /v1/stats (K16). A request is counted when its route is listed in
// `stats.count`, it was answered below 400, and it is not internal: internal = the configured header is
// present or the client address is in `internalRanges` (the host, containers and test runs). A preview or
// quote asked for one of the project's own wallets (`kawal.internalWallets`: the ready-made example on /judge
// and the demo-wallet quote on /swap) is not counted either: it shows Kawal, it is not someone using it.
import { BlockList, isIP } from 'node:net';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Limits } from '../config.js';
import type { UsageStore } from './usage.js';

export function internalCheck(lim: Pick<Limits['stats'], 'internalRanges' | 'internalHeader'>): (req: FastifyRequest) => boolean {
  const list = new BlockList();
  for (const cidr of lim.internalRanges) {
    const [net, bits] = cidr.split('/') as [string, string];
    list.addSubnet(net, Number(bits), isIP(net) === 6 ? 'ipv6' : 'ipv4');
  }
  return (req) => {
    if (req.headers[lim.internalHeader] !== undefined) return true;
    const ip = req.clientIp.startsWith('::ffff:') ? req.clientIp.slice(7) : req.clientIp;
    const family = isIP(ip);
    return !family || list.check(ip, family === 6 ? 'ipv6' : 'ipv4');
  };
}

/** "METHOD /route" → counter: exact Fastify route patterns, or a path prefix when the key ends in `*`. */
export function counterFor(count: Record<string, string>): (method: string, route: string | undefined, path: string) => string | null {
  const exact = new Map<string, string>();
  const prefixes: [string, string, string][] = [];
  for (const [key, kind] of Object.entries(count)) {
    const [method, pattern] = key.split(' ') as [string, string];
    if (pattern.endsWith('*')) prefixes.push([method, pattern.slice(0, -1), kind]);
    else exact.set(`${method} ${pattern}`, kind);
  }
  return (method, route, path) => {
    const hit = route ? exact.get(`${method} ${route}`) : undefined;
    if (hit) return hit;
    return prefixes.find(([m, p]) => m === method && path.startsWith(p))?.[2] ?? null;
  };
}

/** True when a JSON body's `from` is one of the project's own wallets. */
export function projectWalletCheck(wallets: string[]): (body: unknown) => boolean {
  const own = new Set(wallets.map((a) => a.toLowerCase()));
  return (body) => {
    const from = (body as { from?: unknown } | null | undefined)?.from;
    return typeof from === 'string' && own.has(from.trim().toLowerCase());
  };
}

export function registerUsageCounter(app: FastifyInstance, store: Pick<UsageStore, 'bump' | 'sawToken'>, lim: Limits['stats'], projectWallets: string[] = []): void {
  const internal = internalCheck(lim);
  const ownWallet = projectWalletCheck(projectWallets);
  const counter = counterFor(lim.count);
  app.addHook('onResponse', async (req, reply) => {
    if (reply.statusCode >= 400) return;
    const kind = counter(req.method, req.routeOptions.url, req.url.split('?')[0]!);
    if (!kind || internal(req) || ownWallet(req.body)) return;
    try {
      store.bump(kind);
      const address = (req.params as { address?: string } | undefined)?.address;
      if (kind === 'tokenChecks' && address) store.sawToken(address);
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'usage count failed');
    }
  });
}
