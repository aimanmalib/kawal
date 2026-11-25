// A dApp that shows a Kawal preview before every transaction the wallet is asked to sign.
import { createWalletClient, custom, parseEther, type EIP1193Provider } from 'viem';
import { wrapProvider } from 'kawal-sdk';
import { addresses, qieMainnet } from 'kawal-sdk/registry';

declare const injected: EIP1193Provider; // e.g. window.ethereum or a provider found through EIP-6963

const provider = wrapProvider(injected, { lang: navigator.language }); // fail-open after 15 s; failClosed: true stops instead
const wallet = createWalletClient({ chain: qieMainnet, transport: custom(provider) });

const [account] = await wallet.requestAddresses();
if (!account) throw new Error('no account');
// Kawal's dialog opens first; the wallet only sees the request if the user presses "Continue to wallet".
await wallet.sendTransaction({ account, to: addresses.tokens.wqie.address, value: parseEther('1') });
