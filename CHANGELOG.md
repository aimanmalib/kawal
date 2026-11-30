# Changelog

All notable changes to Kawal are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and versions follow [Semantic Versioning](https://semver.org/). Numbers below come from [`docs/MEASURED.md`](docs/MEASURED.md).

## [0.3.0] - 2026-11-30

### Added

- A paid plan unlocks an API key: a wallet whose KawalPlans plan is active signs one message on `/plans` and gets a
  key, shown once. Requests that send it in `x-kawal-key` get every per-IP limit multiplied by the plan's figure
  (10× Builder, 50× Wallet) until the plan's paid time ends; Kawal keeps only the key's SHA-256
  ([decision 0073](docs/decisions/0073-api-keys-for-paid-plans.md)).
- Contract tests reach every branch of `contracts/src`: 100% branch coverage (98/98) next to 100% line coverage,
  138 forge tests; the contracts themselves did not change.
- The demo video on YouTube (unlisted, with subtitles): https://youtu.be/NarlbLqoFt8.

### Changed

- Test counts measured again: 730 tests (138 forge, 592 vitest), quoted in the Description, README, presentation and
  deck.
- The preview engine's options are built in one function for the server and the accuracy script.

## [0.2.2] - 2026-11-30

### Changed

- The pitch deck (`/pitch` and [`docs/deck.pdf`](docs/deck.pdf)) is reprinted from its source: plans can be bought on
  chain, none bought yet; contract line coverage 332/332 with KawalPlans; all three simulation methods missing on
  QIE's public RPC; and the 50 of 50 preview accuracy on other wallets' swaps.
- The README says the demo video was recorded on 29 Nov, before KawalPlans, the npm package and the accuracy
  measurement.

### Fixed

- The page renderer's description pattern no longer has the shape CodeQL flags as polynomial ReDoS (it only ever read
  the server's own template).

## [0.2.1] - 2026-11-30

### Added

- Preview accuracy on swaps by other wallets: `scripts/measure-accuracy.ts` previews the most recent swaps that wallets
  outside the project sent to the QIE Dex router, each on a fork of the block before it, and compares the sender's
  predicted changes with the real receipt. On 30 Nov, 50 of the 50 most recent matched to the unit
  ([`docs/MEASURED.md`](docs/MEASURED.md#preview-accuracy-on-swaps-by-other-wallets)). The Description check ties the
  quoted result to that line.

## [0.2.0] - 2026-11-30

Added after the submission was sent, while the form stays open for edits.

### Added

- `KawalPlans` on QIE mainnet
  ([`0x52897ccd297F936386023dEE270b5EA0a3EC03C8`](https://mainnet.qie.digital/address/0x52897ccd297F936386023dEE270b5EA0a3EC03C8),
  source verified): plans are bought in QIE Stable Coin (QUSDC) on chain and each payment goes straight to the
  treasury. Token, treasury, period and prices are fixed at deployment; the contract has no owner and holds no funds
  ([decision 0068](docs/decisions/0068-plans-paid-in-qusdc-on-chain.md)).
- `GET /v1/plans`, `GET /v1/plans/:owner` and the `/plans` page in English and Malay: prices from
  `config/pricing.json`, the paid-until date read from the chain ([decision 0069](docs/decisions/0069-plans-page-and-api.md)).
- MCP tools that return unsigned transactions (`kawal_guarded_swap_quote`, `kawal_revoke_approvals`), the token's
  on-chain attestation (`kawal_token_attestation`) and the plans (`kawal_plans`): nine tools in all, none of which
  signs. An SVG verdict badge at `/badge/token/<address>.svg`, and the `kawal` command in `kawal-sdk`
  ([decision 0070](docs/decisions/0070-agent-tools-badge-and-cli.md)).
- Each page has its own title, and the server writes a short summary into every page for readers that do not run
  JavaScript, such as crawlers and AI tools: what the page is, links, and the contracts on QIE mainnet
  ([decision 0071](docs/decisions/0071-page-titles-and-a-summary-without-javascript.md)).
- `kawal-sdk` 0.1.0 on npm: `npm install kawal-sdk viem`, and `npx kawal-sdk check <token>` with nothing installed
  first. The site keeps serving the same package as a tarball
  ([decision 0072](docs/decisions/0072-publish-the-sdk-to-npm.md)).
- Plan payments reach the owner: `deploy/plans-notify.sh` reads the `Subscribed` events every ten minutes.
- Accessibility checks cover `/plans` (contrast in both languages, no side scroll, keyboard focus).

## [0.1.0] - 2026-11-30

The version sent to QIE Mainnet Hackathon 3.0, tagged
[`v0.1.0`](https://github.com/aimanmalib/kawal/releases/tag/v0.1.0) when the repository became public.

### Added

- Contracts on QIE mainnet (chain 1990), source verified on the explorer, no owner, no proxy and no fee:
  `KawalRouter` (guarded Qiedex swaps with a minimum output, a tax limit, a QIE Oracle price check and a trial
  sale in the same transaction), `KawalAttest` (permissionless token attestations) and `KawalLens` (read only).
  Addresses: [`config/mainnet.json`](config/mainnet.json).
- API (`apps/api`): transaction preview on a fresh fork of QIE mainnet, token check (buy, transfer, sell),
  guarded swap quotes, approvals, QIELend positions, Watch with web feed and signed webhooks, `/v1/stats`,
  `/v1/plans` (planned prices), OpenAPI description and an MCP endpoint for AI agents whose tools never sign.
- Web app (`apps/web`) in English and Malay: `/tx`, `/token`, `/tokens`, `/swap`, `/approvals`, `/lend`, `/watch`,
  `/judge`, `/pitch`, `/stats`, `/status` and `/docs`.
- SDK `kawal-sdk` 0.1.0 (`packages/sdk`): API client, an EIP-1193 provider wrapper that fails open after 15 s and
  a typed QIE mainnet registry, served as a tarball from the live site.
- Kawal Guard, a browser extension that shows Kawal's preview before the wallet on any dApp, run on official QIE
  dApps and with QIE Wallet 4.2.5 itself ([`evidence/qie-wallet.md`](evidence/qie-wallet.md),
  [decision 0066](docs/decisions/0066-run-kawal-with-qie-wallet-itself.md)).
- Telegram bot [@KawalQIEBot](https://t.me/KawalQIEBot): a token address in, the site's report out
  ([decision 0067](docs/decisions/0067-telegram-bot-for-token-checks.md)).
- What the contracts enforce, what depends on the server and what Kawal keeps, on `/docs`
  ([decision 0065](docs/decisions/0065-security-and-trust-on-docs.md)).
- Daily on-chain attestation of the token board.
- Pitch deck from one source, `deck/kandungan.json` (Malay copy `deck/kandungan.ms.json`): `/pitch` renders it and
  the deck engine prints it to [`docs/deck.pdf`](docs/deck.pdf) ([decision 0045](docs/decisions/0045-one-deck-source-for-pitch-and-pdf.md)).
- Offline test gate (`pnpm gate`) and this repository's CI workflow, which runs the same gate and packs the SDK.

[0.3.0]: https://github.com/aimanmalib/kawal/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/aimanmalib/kawal/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/aimanmalib/kawal/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/aimanmalib/kawal/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/aimanmalib/kawal/releases/tag/v0.1.0
