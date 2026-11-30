# A paid plan unlocks an API key that multiplies the per-IP limits

- Status: accepted
- Date: 2026-11-30

## Context

Decisions [0068](0068-plans-paid-in-qusdc-on-chain.md) and [0069](0069-plans-page-and-api.md) let anyone pay for the
Builder or Wallet plan in QUSDC through KawalPlans, and `config/pricing.json` gives each plan a `limitsTimes` (10 and
50). Nothing read it: a payment was recorded on chain and changed nothing in the API, and the plans page said the key
and the higher limits were not built yet. Kawal has no accounts and should not start keeping user data to sell a plan.

## Decision

- `GET /v1/keys/challenge?account=0x…` returns a Sign-In with Ethereum (EIP-4361) message for the site's domain
  (`config/share.json` origin), chain 1990 and that account, with a statement in the caller's language, a nonce and an
  expiry `keys.challengeSeconds` away (`config/limits.json`, at most 600). Nothing is stored: the nonce carries an
  HMAC-SHA256 of the account, the statement, a random part and both times under `KAWAL_KEY_SECRET`, or a random
  secret for the life of the process when that variable is not set.
- `POST /v1/keys {account, message, signature}` rebuilds the message from its parts and requires the same text, checks
  the HMAC in constant time, the account and the expiry, and verifies the EIP-191 signature with viem `verifyMessage`
  (externally owned accounts). It then reads KawalPlans through the plans service: without an active paid plan it
  answers 403. Otherwise it marks the nonce used (a replay answers 401) and returns a new key once: 32 random bytes in
  base64url, with the header to send it in, the plan, its `limitsTimes` and the `paidUntil` it ends at.
- Only the key's SHA-256 is stored, in `keys.sqlite` in `KAWAL_DATA_DIR` (`CREATE TABLE IF NOT EXISTS`), with the
  account, the plan id and `paidUntil`. A request's key is found by the first 16 hex digits of its hash, then the whole
  hash is compared with `timingSafeEqual`. One account holds one key: a new key replaces the older one, which is how a
  leaked key is turned off. Used nonces are kept until they expire.
- Any request that sends `x-kawal-key` (`keys.header`) with a live key gets every per-IP limit multiplied by its plan's
  `limitsTimes`, read from `config/pricing.json` at request time: previews, token checks, swap quotes, approvals,
  lending, transaction and plan reads, the daily watch limit and the key routes themselves. Its answers carry
  `x-kawal-limits-times`. An unknown key, or one past its `paidUntil`, answers 401 in the caller's language. A request
  without the header is unchanged. MCP passes the header on to the routes its tools call.
- Both key routes share `keys.perMinutePerIp`. `/openapi.json` lists them under "plans", with an `apiKey` security
  scheme on every limited route. `/plans` shows a "Get API key" button when the connected wallet's paid plan is active:
  the wallet signs with `personal_sign` (no transaction) and the key is shown once with a copy button. `/docs` has an
  "API keys" section, and the trust section says what Kawal keeps for a key.
- `keys.enabled: false` removes the key routes and ignores the header, with no code change.

## Consequences

- A payment now changes what the API allows, and the paid plans have something to show for it.
- Kawal keeps, per key holder, a wallet address, a plan id and a time; never the key. Logs never carry the key: the
  request logger writes neither headers nor bodies.
- A key lasts until the plan's paid time at the moment it was made. After paying again, the holder gets a new key on
  `/plans`. A key stops early only when the same account asks for a new one.
- Limits are still counted per IP, now with a larger ceiling for a key; a key used from many IPs gets the multiplied
  limit on each.
- Keys are meant for servers. The routes that answer other origins do not allow the header in a preflight, so a web
  page cannot send a key cross-origin.
- Without `KAWAL_KEY_SECRET`, a restart makes messages that were handed out but not yet signed invalid; keys survive,
  since they live in `keys.sqlite`.
- Contract wallets (EIP-1271) cannot get a key yet: `verifyMessage` checks an ECDSA signature.
- Taking it back: set `keys.enabled` to false; to drop the keys themselves, delete `keys.sqlite`.
