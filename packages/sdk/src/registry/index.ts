// `kawal-sdk/registry`: the QIE Mainnet chain for viem plus typed addresses and ABIs of the contracts
// Kawal uses. Values come from the project's config/mainnet.json (see generated.ts); Kawal's own
// contract addresses are null until they are deployed.
import type { Chain } from 'viem';
import { addresses, chainData } from './generated.js';

export { addresses } from './generated.js';
export { kawalAttestAbi, kawalLensAbi, kawalPlansAbi, kawalRouterAbi } from './generated.js';
export * from './abis.js';

/** viem chain for QIE Mainnet: `createPublicClient({ chain: qieMainnet, transport: http() })`. */
export const qieMainnet = {
  id: chainData.id,
  name: chainData.name,
  nativeCurrency: chainData.nativeCurrency,
  rpcUrls: { default: { http: chainData.rpc } },
  blockExplorers: { default: { name: 'QIE Explorer', url: chainData.explorer } },
} as const satisfies Chain;

export type TokenKey = keyof typeof addresses.tokens;

/** Explorer link for an address or transaction hash on QIE Mainnet. */
export function explorerUrl(kind: 'address' | 'tx', value: string): string {
  return `${chainData.explorer}/${kind}/${value}`;
}
