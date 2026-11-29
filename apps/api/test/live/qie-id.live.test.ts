// Live: the `.qie` zone contract Kawal reads is the one QIE ID (id.qie.digital, QIE's name service) mints into.
// QIE ID's app pays into `names.paymentContract`; that contract's `zoneAddress()` must be `names.registry`.
import { describe, expect, it } from 'vitest';
import { parseAbi } from 'viem';
import { resolveName } from '../../src/approvals/names.js';
import { loadConfig } from '../../src/config.js';
import { Chain } from '../../src/engine/chain.js';
import { httpRpc } from '../../src/engine/rpc.js';

const config = loadConfig();
const upstream = new Chain(config.mainnet.rpc[0]!, httpRpc, config.limits.pool.rpcTimeoutMs);

describe('QIE ID on mainnet', () => {
  it("QIE ID's payment contract points at the zone contract Kawal reads names from", async () => {
    const zone = await upstream.read<string>(config.mainnet.names.paymentContract, parseAbi(['function zoneAddress() view returns (address)']), 'zoneAddress', [], 'latest');
    expect(zone?.toLowerCase()).toBe(config.mainnet.names.registry.toLowerCase());
  });

  it('resolves a registered name through that zone contract', async () => {
    const owner = await resolveName(upstream, config.mainnet.names.registry, 'qie', config.mainnet.names.tld);
    expect(owner).toMatch(/^0x[0-9a-fA-F]{40}$/);
  });
});
