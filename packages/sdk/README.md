# kawal-sdk

Know what a QIE transaction will do before it is signed. A small client for the
[Kawal](https://kawal.sasateguh.com) API, an EIP-1193 provider wrapper with a built-in preview
dialog, and a typed registry of QIE Mainnet (chain 1990) addresses and ABIs for viem.

## Install

The package is served from the Kawal site (it is not on npm):

```sh
npm install https://kawal.sasateguh.com/sdk/kawal-sdk-0.1.0.tgz viem
```

ESM and CommonJS builds, TypeScript types included. `viem` 2.x is a peer dependency.

## Preview every transaction in a dApp

```ts
import { wrapProvider } from 'kawal-sdk';

const provider = wrapProvider(window.ethereum, { lang: 'ms' });
// use `provider` wherever you used window.ethereum (viem `custom(provider)`, ethers BrowserProvider…)
```

`eth_sendTransaction` on QIE Mainnet is simulated first and shown in a dialog (balance changes,
approvals, warnings with a level icon and a written label). "Cancel" rejects with EIP-1193 code 4001;
the wallet never sees the request. Other methods and other chains pass through untouched.

- **Fail-open:** if Kawal does not answer within 15 s (`timeoutMs`), the transaction continues with a
  short "preview unavailable" notice. Set `failClosed: true` to stop it instead.
- **Your own UI:** pass `onPreview(outcome)` and return `true` to continue or `false` to cancel.
  `summarize(preview, translator(lang))` turns a preview into plain lines you can render.
- The dialog lives in a shadow root and writes every value as text. Override colours with
  CSS variables on the page: `--kawal-bg`, `--kawal-text`, `--kawal-accent`, `--kawal-danger`…

## Call the API

```ts
import { createKawal } from 'kawal-sdk';

const kawal = createKawal({ lang: 'en' }); // baseUrl defaults to https://kawal.sasateguh.com
const preview = await kawal.simulate({ from, to, data, value: 10n ** 18n });
const token = await kawal.checkToken('0x…'); // verdict 1, 2 or 3 with the block it was measured at
const approvals = await kawal.approvals('name.qie');
const health = await kawal.lendHealth('0x…');
const quote = await kawal.quoteGuardedSwap({ from, tokenOut, amountIn: 10n ** 18n });
const status = await kawal.status();
```

Errors are `KawalError` with `status` (0 when there was no answer) and `code`.

## Registry

```ts
import { createPublicClient, http } from 'viem';
import { addresses, oracleFeedAbi, qieMainnet } from 'kawal-sdk/registry';

const client = createPublicClient({ chain: qieMainnet, transport: http() });
const [, price] = await client.readContract({ address: addresses.oracle.feeds.QIE, abi: oracleFeedAbi, functionName: 'latestRoundData' });
```

Includes QIEDEX router, factory and pairs, QIE Oracle feeds, QIELend markets, the `.qie` name
registry, the main tokens with decimals, and Kawal's own contracts (`addresses.kawal`, `null` until
deployed) with their ABIs. The values are generated from the project's `config/mainnet.json`.

## License

MIT
