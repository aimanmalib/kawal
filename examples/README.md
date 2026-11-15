# Examples

Two short programs using [`kawal-sdk`](../packages/sdk):

- `preview-before-sign.ts`: a dApp wraps the injected wallet so every transaction on QIE Mainnet
  opens a Kawal preview first.
- `check-before-buy.ts`: a script checks a token, then asks for a guarded swap quote and prints its
  warnings and the transaction to sign.

Install the SDK from the site: `npm install https://kawal.sasateguh.com/sdk/kawal-sdk-0.1.0.tgz viem`.
They are type-checked with the SDK (`pnpm --filter kawal-sdk run typecheck`).
