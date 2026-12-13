# Pay per call: a transfer is used up only by a call that succeeds

- Status: accepted
- Date: 2026-12-13

## Context

Decisions 0075 and 0076 left two gaps, found while reviewing pay per call after Demo Week:

- The payment hook marked a transfer as used before the call it paid for ran. A paid call that then failed (the
  fork engine queue was full, the RPC did not answer, the route threw) still used the transfer up, so the caller paid
  for nothing and had to send a new transfer.
- Every request with a payment header made the API read a transaction receipt from QIE mainnet. Anyone could send
  made-up hashes and make the API read the chain as often as they liked, with no per-IP limit on those reads. A
  hash that had already paid for a call was also read from the chain again before it was refused.

## Decision

- The hook still claims the transfer in `paid-calls.sqlite` before the call runs, so two requests with the same hash
  at the same time cannot both pass. When the answer is sent, a call that answered 400 or above releases the claim
  and the same transfer can pay for the next call; only a call below 400 keeps it, and only that answer carries the
  `x-kawal-paid` header.
- A hash that is not 64 hex characters, or that already paid for a call, is refused before any chain read.
- Headers that are read from the chain and refused are capped per client IP: `limits.perCall.refusedPerMinutePerIp`
  in `config/limits.json` (10 a minute). Each header counts before the read, so parallel requests cannot pass
  together, and a transfer that pays is not counted. Over the cap the API answers 429 `payment_limited` with
  `retry-after` and the payment terms, in English or Malay.
- Not done: binding a transfer to a signature by its payer. A transfer stays a bearer ticket: whoever holds the hash
  first can spend it. The hash is only visible on chain after the payer sent it, the price of one call is 0.01 QUSDC,
  and asking an agent to sign a second message per call adds a step to every client for little protection. This can
  be revisited if the price per call goes up.

## Consequences

- A paid call that fails costs the caller nothing; sending the same hash again retries it.
- Made-up hashes from one address cost at most ten chain reads a minute; other addresses are not affected.
- The claim is held while the call runs: a second request with the same hash during that time is refused as `used`,
  and it can succeed later if the first call fails.
