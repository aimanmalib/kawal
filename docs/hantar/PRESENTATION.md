# Kawal: team presentation

## Who

Kawal has one person behind it. I'm Aiman Malib, a diploma student in Malaysia. I pay for the server and the mainnet
deployment, and I keep the service running after the event. I answer for every claim made about it. You can reach me on
LinkedIn (linkedin.com/in/aimanmalib) or on X (@aimanmalib_).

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
  QIE Dex token, lists and revokes approvals, shows QIELend health, and sends alerts by web feed, webhook or Telegram.
- Contracts (`KawalRouter`, `KawalAttest`, `KawalLens`, `KawalPlans`) on QIE mainnet and verified on the explorer, with 138
  tests and 100% line and branch coverage. By 29 Nov the router had taken 35 calls: 33 went through and 2 were refused, one for tax and
  one because the trial sale failed. A daily job has attested token verdicts on chain every day since
  25 Nov (`docs/MEASURED.md`, from `evidence/mainnet.md`, `evidence/swaps.md` and the chain).
- An SDK with a command line, an OpenAPI description, an embeddable verdict badge, and an MCP server with nine tools
  that never sign.
- `/judge`, a page that lets anyone verify the claims in five minutes, and `/pitch`, the pitch deck (the same slides as [`docs/deck.pdf`](../deck.pdf)).

Numbers are in [`docs/MEASURED.md`](../MEASURED.md); limits are in the README and [`docs/SECURITY.md`](../SECURITY.md).

## What is next

1. Keep the token verdicts on `KawalAttest` current, so wallets can read them without calling Kawal.
2. Offer the preview to QIE Wallet and to dApps on QIE through `kawal-sdk`.
3. The four 90-day targets in the README and on `/pitch` (the same set), counted on chain and on `/stats`.

People use Kawal free. Plans for dApps, AI agents and wallets can be bought in QUSDC on chain through KawalPlans since
30 Nov (none bought yet); a wallet with an active plan gets an API key with 10× or 50× the free limits, while the web app and the contracts stay free and open.
