# Agent tools that return unsigned transactions, an embeddable verdict badge and a command line

- Status: accepted
- Date: 2026-11-30

## Context

Other entries in the same hackathon show AI agent tools that act (one lists 17 MCP tools that create things), badges
that other teams put on their own pages, and a command line that runs with `npx`. Kawal had five read-only MCP tools,
no badge and no command line. Kawal's rule stays as it is: nothing in Kawal signs or sends a transaction for a user.

## Decision

- Four more MCP tools, built like the first five ([decision 0020](0020-mcp-endpoint.md)): each calls its REST route in
  the same process, so validation, limits, `/stats` counting and wording are the route's.
  - `kawal_guarded_swap_quote` (`from`, `tokenOut`, `amountInWei`) calls `POST /v1/swap/quote` and returns the limits
    KawalRouter enforces on chain and the unsigned router transaction.
  - `kawal_revoke_approvals` (`owner`, an address or a `.qie` name) calls `GET /v1/approvals/:owner`, and each
    approval's `revoke` becomes a whole unsigned transaction (chain id, the owner as sender, target, data, value 0):
    `approve(spender, 0)` for an ERC-20, `setApprovalForAll(operator, false)` for an NFT collection.
  - `kawal_token_attestation` (`token`) calls a new route, `GET /v1/token/:address/attestation`. It answers from the
    index of `Attested` events that `/v1/token` already uses and runs no check: the latest verdict of Kawal's attester
    wallet, or null.
  - `kawal_plans` calls a new route, `GET /v1/plans`: the plans in `config/pricing.json` and the payment contract from
    `config/mainnet.json` `kawal.plans`, null while that key is absent or empty.
- Every tool takes an optional `lang` (`en` or `ms`), so an agent can answer one person in Malay over an English
  connection. Every tool keeps `readOnlyHint: true`, since none changes anything; the server instructions, `/docs` and
  the OpenAPI text now say "read-only tools that never sign", and the OpenAPI text takes the tool count from the tool
  list itself.
- `GET /badge/token/<address>.svg` draws a badge in the shields.io layout: "Kawal | No problems found" in green,
  "Check before buying" in amber, "Sell blocked or high tax" in red (verdict 3 also covers a failed buy and a tax of
  50% or more, so "sell blocked" alone would be wrong), and grey for "not checked yet" or "not checked recently".
  - Other sites fetch a badge on every view of their pages, so it never starts a check: it shows the report Kawal
    already holds (the token cache, then the board kept on disk). A report older than `badge.maxReportAgeHours`
    shows grey, so an old green verdict is never shown for a token that may have changed since.
  - Browsers and caches keep it for `badge.cacheSeconds` (both in `config/limits.json`). Its language comes from
    `?lang=` alone, never from the viewer's Accept-Language, so the copy a cache keeps is the same for everyone.
    Every text is escaped; the answer carries `x-content-type-options: nosniff` and `default-src 'none'`.
  - Its operation in `/openapi.json`, and so on `/docs`, gives a Markdown and an HTML snippet that link the badge to
    the token page.
- kawal-sdk carries a `kawal` command (`src/cli.ts`, bundled by the existing build into `dist/bin/kawal.js` with the
  few viem helpers it uses, and declared in `bin`): `kawal check <token>`, `kawal preview --from --to [--data]
  [--value]` and `kawal help`, with `--lang ms` and `--base-url`. Its text is the SDK's English and Malay messages, the
  preview lines come from the same `summarize` the preview dialog uses, and text from the API is printed without
  control characters. Once the tarball is deployed,
  `npx https://kawal.sasateguh.com/sdk/kawal-sdk-0.1.0.tgz check 0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5` runs it.
  `/docs` and the SDK README show it.

## Consequences

- `apps/api/test/mcp.test.ts`, `badge.test.ts`, `openapi.test.ts` and `config.test.ts`, and
  `packages/sdk/test/cli.test.ts`, cover the tools, the badge, the documented routes and the command. The `/docs`
  e2e fixtures were written again from the OpenAPI document.
- The CDN caches `.svg` paths by default and may give browsers a longer lifetime than `badge.cacheSeconds`; the
  badge's `cache-control` is measured on the live site after deployment.
- Rolling back: remove the four `TOOLS` entries and the two routes they call, `registerBadge` in `app.ts`, and the
  `bin` entry with the third build step. Nothing else depends on them.
