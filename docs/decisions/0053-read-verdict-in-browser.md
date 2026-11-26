# The token page reads its verdict from the chain in the browser, without the Kawal API

- Status: accepted
- Date: 2026-11-26

## Context

Kawal writes the token board's verdicts to KawalAttest once a day. The token page showed the attesting transaction,
but a visitor still had to trust Kawal's own API for what the chain holds. A verdict is only useful on chain if
anyone can read it there without Kawal in between.

## Decision

- A "Read it on chain" button on `/token/<address>` makes one JSON-RPC `eth_call` from the browser to the first RPC
  in `config/mainnet.json`, calling `KawalAttest.latest(attester, token)`. The address, attester and ABI come from
  the registry `kawal-sdk` ships; the request timeout is `web.chainReadTimeoutMs` in `config/limits.json`.
- The answer (verdict, check block, time written, report hash) is shown beside the report and marked *matches* only
  when verdict, check block and report hash all equal the attestation Kawal's API reports; otherwise *differs*, or
  *none* when neither side has one. When the attested check is older than the report shown, the page says so.
- The CSP `connect-src` lists the RPC origin in `config/limits.json`. `loadConfig` refuses a config whose
  `connect-src` does not allow `rpc[0]` (loopback forks excepted), so changing the RPC cannot silently break the
  button.
- The code that encodes and decodes the call uses `viem` and loads only when the button is pressed, so the first
  page's bundle does not grow.
- `examples/read-verdict.ts` does the same read in Node with `viem` in a few lines.

No contract, address or page is added.

## Consequences

- The browser talks to a public QIE RPC directly when, and only when, the visitor presses the button.
- If the first RPC is down, the page reports the error and offers to read again; it does not fall back to the API.
