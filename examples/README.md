# Examples

Three short programs using [`kawal-sdk`](../packages/sdk):

- `preview-before-sign.ts`: a dApp wraps the injected wallet so every transaction on QIE Mainnet
  opens a Kawal preview first.
- `check-before-buy.ts`: a script checks a token, then asks for a guarded swap quote and prints its
  warnings and the transaction to sign.
- `read-verdict.ts`: reads Kawal's latest verdict for a token straight from QIE Mainnet with `viem`,
  calling `KawalAttest.latest(attester, token)` on the public RPC. It needs no Kawal API and no key;
  the address and ABI come from `kawal-sdk/registry`. Run it as `node read-verdict.ts <token address>`.
  Answer on 26 Nov 2026 (UTC) for `0xf0f1de70bed05adc4aa2eaed6a25c34aaeca58d5`:
  `verdict 2 for the check at block 12174999, report hash 0xb146bf5c…9baf0a8f`.

The token page on the site does the same read in the browser: "Read it on chain" under the report.

Install the SDK from npm: `npm install kawal-sdk viem` (the site serves the same package: `npm install https://kawal.sasateguh.com/sdk/kawal-sdk-0.1.0.tgz viem`).
They are type-checked with the SDK (`pnpm --filter kawal-sdk run typecheck`).
