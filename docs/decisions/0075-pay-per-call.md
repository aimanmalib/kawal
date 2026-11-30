# Pay per call in QIE Stable Coin, for AI agents and anyone over the free limits

- Status: accepted
- Date: 2026-11-30

## Context

Kawal's paid access was monthly: a plan bought on KawalPlans (decision 0069) unlocks an API key with higher limits
(decision 0073). An AI agent or a script that needs a few calls over the free limits had to buy a month. Pay-per-call
schemes in the style of HTTP 402 let a client pay for exactly the call it makes, with its own wallet.

## Decision

- A request may carry, in the header `limits.perCall.header` (`x-kawal-payment`), the hash of a QIE Stable Coin transfer
  to the plans treasury. If that transaction succeeded, sends at least `limits.perCall.priceBaseUnits` (10000 base
  units = 0.01 QUSDC) to the treasury and was mined within the last `maxAgeBlocks` blocks, the request passes every
  per-IP limit once and the answer carries `x-kawal-paid`.
- Each transfer pays for one call: its hash is kept in `paid-calls.sqlite` (with the payer and the amount), and a second
  use is refused. A transfer that does not pay answers 402 `payment_invalid` with a reason (`format`, `pending`,
  `failed`, `noTransfer`, `tooSmall`, `tooOld`, `used`) in English or Malay.
- A rate-limited answer (429 `rate_limited`) also says how to pay: header, chain id, token address, symbol, decimals,
  amount, treasury and maximum age.
- Kawal still signs nothing: the caller sends the transfer from its own wallet. The transfer is read from QIE mainnet
  with the same RPC client as every other read.
- `limits.perCall.enabled: false` ignores the header.

## Consequences

An agent can pay 0.01 QUSDC for one more call without an account, a plan or a key. Reading the transfer adds two RPC
reads to a paid request. The store holds transaction hashes, payers and amounts only; the payer is already public on
chain. `apps/api/test/pay-per-call.test.ts` covers each reason, the single use and the 429 payment terms; the API test
checks that the header is read when the switch is on and ignored when it is off.

## Undo

Set `limits.perCall.enabled` to false in `config/limits.json` and deploy. Paid transfers stay in `paid-calls.sqlite`.
