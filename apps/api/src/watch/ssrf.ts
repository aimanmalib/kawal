// Webhook destinations must be public HTTPS hosts (PRD 4.8). Checked twice: when the subscription is made
// (the name must resolve, and only to public addresses) and on every delivery, where the socket connects
// to the address this module's lookup returned, so a name that later resolves to a private address
// (DNS rebinding) is refused at connect time instead of reaching an internal service.
import { BlockList, isIP } from 'node:net';
import { lookup as dnsLookup } from 'node:dns/promises';

// Two lists: node's BlockList also matches IPv4 addresses against IPv6 rules (as ::ffff:a.b.c.d).
const blocked4 = new BlockList();
const blocked6 = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked4.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [
  ['::', 128], ['::1', 128], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64],
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
] as const) blocked6.addSubnet(net, bits, 'ipv6');

/** True only for globally routable unicast addresses. IPv4-mapped and translated IPv6 forms are refused. */
export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !blocked4.check(ip, 'ipv4');
  return family === 6 && !blocked6.check(ip, 'ipv6');
}

export type Resolver = (host: string) => Promise<{ address: string; family: number }[]>;
export const systemResolver: Resolver = (host) => dnsLookup(host, { all: true, verbatim: true });

export type WebhookCheck = { ok: true; url: URL } | { ok: false; reason: 'invalid' | 'scheme' | 'credentials' | 'port' | 'host' | 'private' | 'unresolved' };

const LOCAL_NAMES = /(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/i;

/** Parses and checks a webhook URL, resolving its host once. */
export async function checkWebhookUrl(raw: string, ports: number[], resolve: Resolver = systemResolver): Promise<WebhookCheck> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (url.protocol !== 'https:') return { ok: false, reason: 'scheme' };
  if (url.username || url.password) return { ok: false, reason: 'credentials' };
  if (!ports.includes(url.port ? Number(url.port) : 443)) return { ok: false, reason: 'port' };
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || LOCAL_NAMES.test(host)) return { ok: false, reason: 'host' };
  if (isIP(host)) return isPublicAddress(host) ? { ok: true, url } : { ok: false, reason: 'private' };
  let addresses: { address: string }[];
  try {
    addresses = await resolve(host);
  } catch {
    return { ok: false, reason: 'unresolved' };
  }
  if (addresses.length === 0) return { ok: false, reason: 'unresolved' };
  if (!addresses.every((a) => isPublicAddress(a.address))) return { ok: false, reason: 'private' };
  return { ok: true, url };
}

type Answer = { address: string; family: number };
type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | Answer[], family?: number) => void;

/**
 * A `lookup` for http(s).request that resolves the host and hands back the first public address, failing
 * when any answer is private. The connection is made to exactly the address checked here.
 */
export function guardedLookup(resolve: Resolver = systemResolver) {
  return (host: string, opts: { all?: boolean } | number | undefined, cb: LookupCallback): void => {
    const fail = (msg: string) => cb(Object.assign(new Error(msg), { code: 'EKAWALBLOCKED' }), '', 0);
    // Node asks for every address (`all`) when it races IPv4 and IPv6; answer in the shape it asked for.
    const answer = (a: Answer) => (typeof opts === 'object' && opts?.all ? cb(null, [a]) : cb(null, a.address, a.family));
    if (isIP(host)) {
      if (isPublicAddress(host)) answer({ address: host, family: isIP(host) });
      else fail('webhook address is not public');
      return;
    }
    resolve(host).then(
      (list) => {
        const first = list[0];
        if (!first || !list.every((a) => isPublicAddress(a.address))) return fail('webhook address is not public');
        answer(first);
      },
      (err: NodeJS.ErrnoException) => cb(err, '', 0),
    );
  };
}
