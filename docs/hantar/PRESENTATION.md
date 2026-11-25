# Kawal: team presentation

## Who

Kawal is built and run by one person. I'm Aiman Malib, a solo founder in Malaysia. I pay for the server and the
mainnet deployment, I keep the service running after the event, and I answer for every claim made about it. You can
reach me on LinkedIn (linkedin.com/in/aimanmalib) or on X (@aimanmalib_).

How AI is used to build it is in [`POLISI-AI.md`](POLISI-AI.md), the README section "AI disclosure" and
[`AI_USAGE.md`](../../AI_USAGE.md).

## Why

On most chains a wallet shows what a transaction will do before you sign it. On QIE it cannot: the public RPC has no
`eth_simulateV1` (all five endpoints answer error -32601), and the usual safety tools do not support chain 1990.
People sign approvals and swaps blind, and a token that cannot be sold again looks like any other token.

Kawal closes that gap for users, and gives the tools to the builders who come next: a wallet or a dApp on QIE can add
a preview with one SDK call, and an AI agent can check a transaction through MCP before it asks anyone to sign.

## What exists today

- A live app at https://kawal.sasateguh.com, in English and Bahasa Melayu, that previews any transaction, checks any
  Qiedex token, lists and revokes approvals, shows QIELend health, and sends alerts.
- Contracts (`KawalRouter`, `KawalAttest`, `KawalLens`) on QIE mainnet and verified on the explorer, with 91
  tests and 100% line coverage. One guarded buy and two refused buys are on record, and the verdicts of 17 Qiedex
  tokens are attested on chain (`docs/MEASURED.md`, from `evidence/mainnet.md` and `evidence/attestations.md`).
- An SDK, an OpenAPI description, and an MCP server with five read-only tools.
- `/judge`, a page that lets anyone verify the claims in five minutes, and `/pitch`, the pitch deck (the same slides as [`docs/deck.pdf`](../deck.pdf)).

Numbers are in [`docs/MEASURED.md`](../MEASURED.md); limits are in the README and [`docs/SECURITY.md`](../SECURITY.md).

## What is next

1. Keep the token verdicts on `KawalAttest` current, so wallets can read them without calling Kawal.
2. Offer the preview to QIE Wallet and to dApps on QIE through `kawal-sdk`.
3. The four 90-day targets in the README and on `/pitch` (the same set), counted on chain and on `/stats`.

The service stays free during the beta. The plan after that is a paid API for wallets and dApps with higher limits,
while the web app and the contracts stay free and open.
