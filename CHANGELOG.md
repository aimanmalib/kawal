# Changelog

All notable changes to Kawal are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and versions follow [Semantic Versioning](https://semver.org/). Numbers below come from [`docs/MEASURED.md`](docs/MEASURED.md).

## [Unreleased]

### Changed

- Container health checks ([decision 0082](docs/decisions/0082-sparse-healthchecks.md)): kawal-api every 120 s with
  `http.get` instead of `fetch`, kawal-watch and kawal-bot every 300 s, all three every 2 s during their start period.
  The watch check reads `limits.json` alone instead of loading the whole config. `deploy/deploy.sh` waits for all three
  containers to be healthy and exits 1 when one is not.

- Dependencies ([decision 0080](docs/decisions/0080-patch-dependency-advisories.md)): `ws` 8.23.2 through a pnpm
  override (viem pins 8.21.0, which has a memory exhaustion advisory), `cross-spawn` 7.1.2, and `eslint` 10.17.0 with
  `typescript-eslint` 8.75.0 so `minimatch` is 11.0.13. No open Dependabot alert remains.

- `config/mainnet.json` `kawal.internalWallets` gains the owner's second wallet
  ([decision 0078](docs/decisions/0078-owner-second-wallet-is-internal.md)), so a swap the owner makes from it is
  counted with the project's own swaps and never as outside use.

- The guarded-swap count behind `/v1/stats` keeps its progress in `swaps.sqlite` in the data directory
  ([decision 0079](docs/decisions/0079-swap-count-progress-on-disk.md)), so a restart reads only the blocks since the
  last scan instead of every block since the router was deployed. Only totals and a SHA-256 of each outside wallet
  are kept; a change to the router or the internal wallet list starts the count over.

### Fixed

- The preview fork pool no longer stops for good ([decision 0083](docs/decisions/0083-pool-revives-stopped-forks.md)).
  A slot whose restart budget is spent, or whose fork did not start in time, is launched again after
  `pool.reviveSeconds` (60), and the budget resets after a finished job. Each unexpected anvil exit is logged with its
  exit code, signal and the end of its stderr, and `/healthz` shows `pool.revivingInMs`. The token board sweep starts
  even when the pool fails at boot.

- The daily attestation asks for a token report up to `attest.reportTries` times (3), `attest.reportRetrySeconds` (45)
  apart, so a preview fork that is starting again no longer costs the day. When it still fails, the log and the warning
  name the HTTP status and the API's error code, and the warning says what to do (`attest.failHints`, or
  `ATTEST_HINT_<CODE>` in the host settings). The reason is read from the current run only, never from an older one.

- The uptime watch (`deploy/uptime.sh`) notices when token previews are down while the site still answers. No ready
  fork in `/healthz` in two checks in a row sends one warning a day with the likely cause and what to do, and one info
  line follows when a fork is ready again.

- Page rendering no longer slows down with the square of unclosed description tags in the template: the tag
  rewrites use a linear `indexOf` search ([decision 0081](docs/decisions/0081-code-scanning-alerts.md); CodeQL
  `js/polynomial-redos`).
- Pay per call over MCP ([decision 0076](docs/decisions/0076-pay-per-call-over-mcp.md)): a `POST /mcp` request with
  `x-kawal-payment` used the transfer up on the request itself while the tool call inside it went out without the
  header, so the payment bought nothing. The header now passes to the route each tool call reaches: one transfer pays
  for one tool call, and an `initialize` or `tools/list` request leaves it unused.

- Pay per call ([decision 0077](docs/decisions/0077-pay-per-call-only-for-a-call-that-succeeds.md)): a paid call that
  answered 400 or above still used the transfer up; now the transfer is released and can pay for the retry. A hash
  that already paid is refused without a chain read, and payment headers refused after a chain read are capped at
  `limits.perCall.refusedPerMinutePerIp` per IP a minute (429 `payment_limited`).

- `kawal-sdk`: trailing slashes on `baseUrl` are now removed with a plain loop instead of the `/\/+$/` regex, which
  backtracked quadratically on a long run of slashes (CodeQL `js/polynomial-redos`). Behaviour is unchanged; the
  package version stays 0.1.0 until the next release.

## [0.3.5] - 2026-11-30

### Changed

- README: the one-command claim check paragraph says "pass or fail" in words. The repository's GitHub social preview
  now shows the same card as the site.
- README and the submitted Description, after an AI red-team review: the one-command check is said to check the main
  mainnet claims, not every claim; pay per call works through the REST API, not yet through the MCP tools; the Mainnet
  evidence intro names the 50 outside swaps the accuracy check replays; the review line says the red-team reviews were
  AI sessions; the Malay plan line says Builder adds daily Watch subscriptions, not webhooks.

## [0.3.4] - 2026-11-30

### Added

- Pay per call ([decision 0075](docs/decisions/0075-pay-per-call.md)): over the free limits, a request whose
  `x-kawal-payment` header carries the hash of a recent transfer of 0.01 QUSDC to the treasury passes every per-IP
  limit once; each transfer pays for one call, and a rate-limited answer says what to pay and where. Kawal signs
  nothing: the agent or script pays from its own wallet. Live proof on mainnet: [`evidence/pay-per-call.md`](evidence/pay-per-call.md).
- Test counts measured again: 755 tests (138 forge, 617 vitest), quoted in the Description, README and deck.
- `node scripts/check-claims.mjs`: from a clone, with Node 20 or later and nothing installed, it checks the main
  mainnet claims (contract code and verified source, the refused and guarded buys, the `GuardedSwap` count, the live
  site, the MCP server, the test badge) against the README, `config/mainnet.json` and `docs/MEASURED.md`. A recorded
  run passed 15 of 15: [`evidence/check-claims.md`](evidence/check-claims.md).
- README: a short "Checked and attacked" summary of the fuzz and invariant tests, CodeQL, the red-team reviews and the
  accuracy replay.

## [0.3.3] - 2026-11-30

### Changed

- The AI disclosure, approved by the author, says what he did: he chose the problem, set the rules every part follows
  (both languages, every number measured, no invented users), decided what to build and when, and can explain the
  architecture; AI planning sessions wrote the specification and AI coding agents wrote the code and tests. The same text
  is in the policy note, README, `AI_USAGE.md`, /judge and the deck, in English and Malay; the Description and the home
  page carry the short form. Deck reprinted.
- Test counts measured again: 746 tests (138 forge, 608 vitest), quoted in the Description, README and deck; the demo
  video keeps the 745 of its 30 Nov cut. The 90-day milestones count 2 SDK downloads from the site.
- /judge and /docs suggest "a QIE dApp such as QIE Dex" for Kawal Guard instead of any QIE dApp; the short disclosure
  also names the AI specification; the README notes the 2 guarded swaps signed in QIE Wallet on 30 Nov (35 on chain).

### Fixed

- `/v1/stats` no longer counts a guarded swap twice after a restart: one scan of the router's events runs at a time,
  callers share it, and it starts when the server boots. Read straight from the chain, the router has 35 guarded swaps,
  all from the project's own wallets; after several restarts the live counter had shown more.

## [0.3.2] - 2026-11-30

### Changed

- The README starts with the demo video (98 s, with a thumbnail that links to it), the judges' two-minute path and the
  deck PDF; the tagline is also in Malay.
- Kawal Guard is described as working on dApps that never integrated Kawal rather than on every dApp, in the README and
  on the site, as its limits say.
- The Watch page names Telegram alerts (`/watch` in @KawalQIEBot), and /docs says what a Telegram watch keeps.
- The 29 Nov cut of the demo video is private on YouTube; the changelog and build log link only the final cut.
- `llms.txt` names the demo video, the Telegram bot's `/watch`, and the Guard and chain-1990 evidence.
- The README and the Description open with Kawal as developer infrastructure (a REST API, an npm SDK, an MCP server and a
  browser extension, with `KawalRouter` enforcing the limits on chain), and the business sections name who pays for this
  layer elsewhere: Consensys bought Wallet Guard for MetaMask and Phantom bought Blowfish, both in 2024 (sources in the
  README). Deck reprinted.
- `/judge` explains why a check of Kawal's own test tokens stops at the first buy, and points to the refused buy in the
  next step.

## [0.3.1] - 2026-11-30

### Added

- @KawalQIEBot sends Kawal Watch alerts to a chat: `/watch <address or name.qie>` subscribes the chat through the public
  Watch API, `/watches` lists its watches and `/unwatch` stops them. Each alert names the address and links the
  explorer transaction, in English or Malay; a chat keeps up to 5 watches
  ([decision 0074](docs/decisions/0074-telegram-watch-alerts.md)).
- Kawal Guard tried on two more official QIE dApps: on QUSDC Stable its preview opened before the wallet; QIELend's
  Content-Security-Policy blocks calls to the Kawal API, so there Guard said the preview was unavailable and let the
  request go on ([`evidence/guard-dapps.md`](evidence/guard-dapps.md)). `scripts/guard-on-dapps.ts` can show a dApp a
  real holder's public address, read only, and run its flows by id.
- [`evidence/other-tools-chain-1990.md`](evidence/other-tools-chain-1990.md): GoPlus and honeypot.is refuse chain
  1990, with Ethereum as a control.

### Changed

- The bot container mounts only its own `bot/` data folder, so it cannot read the API keys, the token board or webhook
  watches.
- Test counts measured again: 745 tests (138 forge, 607 vitest), quoted in the Description, README, presentation, deck
  and the demo video's numbers scene. Deck reprinted.
- The demo video's final cut, on YouTube at https://youtu.be/FXW3gpLDJcY: the numbers scene and its narration say 745 tests,
  the MCP request shows the two headers the endpoint needs, the Guard line says "a dApp that never added Kawal"
  instead of "every dApp", and the Guard scene is dated 29 Nov (UTC). Its subtitles no longer overlap.
- The Builder plan says what its key adds: the 10× limits from any server, daily watch subscriptions included. Signed
  webhooks were never limited to it.
- The README's Privacy and Limitations sections say what a Telegram watch keeps, for how long, and how late its alerts
  can arrive.

### Fixed

- `/docs` no longer says the KawalPlans contract is not deployed.

## [0.3.0] - 2026-11-30

### Added

- A paid plan unlocks an API key: a wallet whose KawalPlans plan is active signs one message on `/plans` and gets a
  key, shown once. Requests that send it in `x-kawal-key` get every per-IP limit multiplied by the plan's figure
  (10× Builder, 50× Wallet) until the plan's paid time ends; Kawal keeps only the key's SHA-256
  ([decision 0073](docs/decisions/0073-api-keys-for-paid-plans.md)).
- Contract tests reach every branch of `contracts/src`: 100% branch coverage (98/98) next to 100% line coverage,
  138 forge tests; the contracts themselves did not change.
- The demo video on YouTube (unlisted, with subtitles): the 29 Nov cut, since made private and replaced in 0.3.1 by
  https://youtu.be/FXW3gpLDJcY.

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

[0.3.5]: https://github.com/aimanmalib/kawal/compare/v0.3.4...v0.3.5
[0.3.4]: https://github.com/aimanmalib/kawal/compare/v0.3.3...v0.3.4
[0.3.3]: https://github.com/aimanmalib/kawal/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/aimanmalib/kawal/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/aimanmalib/kawal/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/aimanmalib/kawal/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/aimanmalib/kawal/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/aimanmalib/kawal/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/aimanmalib/kawal/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/aimanmalib/kawal/releases/tag/v0.1.0
