// Client address for rate limits. The site sits behind a CDN and a reverse proxy: Fastify's trustProxy
// turns the proxy's X-Forwarded-For into req.ip (the CDN edge), and the CDN's own client header is
// believed only when that peer really is one of the CDN's ranges. Anyone else sending the header
// directly is rate limited on their own address.
import { BlockList, isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';

export interface ClientIpOptions {
  trustedRanges: string[];
  header: string;
}

export function clientIpResolver({ trustedRanges, header }: ClientIpOptions): (req: FastifyRequest) => string {
  const list = new BlockList();
  for (const cidr of trustedRanges) {
    const [net, bits] = cidr.split('/') as [string, string];
    list.addSubnet(net, Number(bits), isIP(net) === 6 ? 'ipv6' : 'ipv4');
  }
  const name = header.toLowerCase();
  return (req) => {
    const peer = req.ip;
    const family = isIP(peer);
    if (!family || !list.check(peer, family === 6 ? 'ipv6' : 'ipv4')) return peer;
    const raw = req.headers[name];
    const claimed = (Array.isArray(raw) ? raw[0] : raw)?.trim();
    return claimed && isIP(claimed) ? claimed : peer;
  };
}
