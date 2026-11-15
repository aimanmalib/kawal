// Mainnet facts the browser needs (chain id, RPC, explorer, native currency, name TLD), read from config/mainnet.json.
import mainnet from '../../../../config/mainnet.json';

export const chain = {
  id: mainnet.chainId,
  name: mainnet.name,
  rpc: mainnet.rpc,
  explorer: mainnet.explorer.url,
  native: mainnet.nativeCurrency,
  tld: mainnet.names.tld,
  tokens: mainnet.tokens,
  blockTimeSeconds: mainnet.blockTimeSeconds,
};

export const explorerAddress = (a: string) => chain.explorer + '/address/' + a;
export const explorerBlock = (n: number) => chain.explorer + '/block/' + n;
export const explorerTx = (h: string) => chain.explorer + '/tx/' + h;
