// Mainnet facts the browser needs (chain id, RPC, explorer, native currency, name TLD), read from config/mainnet.json.
import mainnet from '../../../../config/mainnet.json';

export const chain = {
  id: mainnet.chainId,
  name: mainnet.name,
  rpc: mainnet.rpc,
  explorer: mainnet.explorer.url,
  native: mainnet.nativeCurrency,
  tld: mainnet.names.tld,
  /** QIE ID is QIE's name service: `.qie` names live in the zone contract `names.registry`. */
  qieId: { product: mainnet.names.product, app: mainnet.names.app },
  /** QIE's own wallet, found by its EIP-6963 id and listed first. */
  qieWallet: mainnet.qieWallet,
  tokens: mainnet.tokens,
  blockTimeSeconds: mainnet.blockTimeSeconds,
};

export const explorerAddress = (a: string) => chain.explorer + '/address/' + a;
export const explorerBlock = (n: number) => chain.explorer + '/block/' + n;
export const explorerTx = (h: string) => chain.explorer + '/tx/' + h;
