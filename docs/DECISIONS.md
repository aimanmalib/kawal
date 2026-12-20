# Design decisions

Each design decision is recorded as a short file in [`decisions/`](decisions/); this table lists them in order.

| No. | Decision | Status | Date |
|---|---|---|---|
| [0001](decisions/0001-stack-and-layout.md) | Stack and repository layout | accepted | 2026-11-15 |
| [0002](decisions/0002-mainnet-spike-findings.md) | Mainnet spike findings and Solidity dependencies | accepted | 2026-11-15 |
| [0003](decisions/0003-api-skeleton-and-anvil-pool.md) | API skeleton, configuration loading and the anvil pool | accepted | 2026-11-15 |
| [0004](decisions/0004-preview-engine.md) | Preview engine and POST /v1/simulate | accepted | 2026-11-15 |
| [0005](decisions/0005-warning-rules.md) | Warning rules R01–R16 | accepted | 2026-11-15 |
| [0006](decisions/0006-token-check.md) | Token check and token board before KawalLens | accepted | 2026-11-15 |
| [0007](decisions/0007-web-app.md) | Web app: static React build, text and chain facts from config | accepted | 2026-11-15 |
| [0008](decisions/0008-deploy.md) | Deploy: one container behind the host proxy | accepted | 2026-11-14 |
| [0009](decisions/0009-attest-and-lens-contracts.md) | KawalAttest and KawalLens: input rules and tolerant reads | accepted | 2026-11-15 |
| [0010](decisions/0010-guarded-router.md) | KawalRouter: input checks, measurements and rounding | accepted | 2026-11-15 |
| [0011](decisions/0011-fixture-token-and-contract-test-layers.md) | Fixture token rules and the contract test layers | accepted | 2026-11-15 |
| [0012](decisions/0012-deploy-and-evidence-scripts.md) | Deploy and evidence scripts, rehearsed on a fork | accepted | 2026-11-15 |
| [0013](decisions/0013-guarded-swap-quote-and-page.md) | Guarded swap quote and the /swap page | accepted | 2026-11-15 |
| [0014](decisions/0014-approvals-list-and-revoke.md) | Approvals list and revoke | accepted | 2026-11-15 |
| [0015](decisions/0015-watch-subscriptions-and-alerts.md) | Watch: subscriptions, feeds, webhooks and alerts | accepted | 2026-11-15 |
| [0016](decisions/0016-qielend-health-and-a3.md) | QIELend health page and the A3 watch alert | accepted | 2026-11-15 |
| [0017](decisions/0017-a4-status-and-stats.md) | A4 held-token alert, /status and /stats | accepted | 2026-11-15 |
| [0018](decisions/0018-sdk-packaging-and-provider-wrapper.md) | kawal-sdk: packaging, registry and the provider wrapper | accepted | 2026-11-15 |
| [0019](decisions/0019-openapi-and-docs-page.md) | /openapi.json and the /docs page | accepted | 2026-11-15 |
| [0020](decisions/0020-mcp-endpoint.md) | MCP endpoint for AI agents | accepted | 2026-11-16 |
| [0021](decisions/0021-measurement-method.md) | How the public numbers are measured | accepted | 2026-11-16 |
| [0022](decisions/0022-submission-text-before-mainnet.md) | Submission text before the contracts are on mainnet | accepted | 2026-11-16 |
| [0023](decisions/0023-demo-video-v1.md) | Demo video version 1 | accepted | 2026-11-16 |
| [0024](decisions/0024-sent-transaction-lookup.md) | Reading back a sent transaction by its hash | accepted | 2026-11-17 |
| [0025](decisions/0025-no-reverse-name-lookup.md) | No reverse `.qie` name lookup | accepted | 2026-11-17 |
| [0026](decisions/0026-mainnet-deployment.md) | Mainnet deployment run and source verification | accepted | 2026-11-17 |
| [0027](decisions/0027-token-attestations-on-mainnet.md) | Publishing token verdicts to KawalAttest on mainnet | accepted | 2026-11-17 |
| [0028](decisions/0028-measured-swaps-on-mainnet.md) | Measuring the preview against real swaps on mainnet | accepted | 2026-11-17 |
| [0029](decisions/0029-swap-gas-limit-from-the-preview.md) | Swap gas limit from the preview | accepted | 2026-11-17 |
| [0030](decisions/0030-demo-video-swap-scene-on-mainnet.md) | Demo video swap scene recorded on mainnet | accepted | 2026-11-17 |
| [0031](decisions/0031-90-day-milestone-targets.md) | 90-day milestone targets measured from /stats | accepted | 2026-11-17 |
| [0032](decisions/0032-link-preview-card.md) | Link preview card written by the server | accepted | 2026-11-22 |
| [0033](decisions/0033-ai-usage-file.md) | AI usage file at the repository root | accepted | 2026-11-23 |
| [0034](decisions/0034-video-source-in-repo.md) | Demo video source in the repository | accepted | 2026-11-23 |
| [0035](decisions/0035-home-page-story-and-gallery.md) | Home page story and gallery of real transactions | accepted | 2026-11-24 |
| [0036](decisions/0036-honest-usage-counts.md) | Usage counts that leave out known own and review traffic | accepted | 2026-11-24 |
| [0037](decisions/0037-submission-text-matches-the-measurements.md) | Submission text that matches the measurements | accepted | 2026-11-25 |
| [0038](decisions/0038-home-page-first-screen-and-story.md) | Home page first screen and story order | accepted | 2026-11-25 |
| [0039](decisions/0039-token-board-kept-on-disk.md) | Token board kept on disk, refreshed by a scheduled sweep | accepted | 2026-11-25 |
| [0040](decisions/0040-empty-pool-is-not-a-blocked-sale.md) | A pool that quotes 0 tokens is an empty pool, not a blocked sale | accepted | 2026-11-25 |
| [0041](decisions/0041-one-ai-disclosure-and-who-built-this.md) | One AI disclosure text and a "Who built this" box | accepted | 2026-11-25 |
| [0042](decisions/0042-judge-path-without-a-wallet.md) | A judge's path without a wallet | accepted | 2026-11-25 |
| [0043](decisions/0043-four-ways-in-and-the-oracle-check-in-view.md) | Four ways into /judge, the oracle check in view, and a new-user guide | accepted | 2026-11-25 |
| [0044](decisions/0044-daily-attestation.md) | Daily on-chain attestation of the token board, shown on every token page | accepted | 2026-11-25 |
| [0045](decisions/0045-one-deck-source-for-pitch-and-pdf.md) | One deck source for /pitch and the PDF | accepted | 2026-11-25 |
| [0046](decisions/0046-demo-video-v2.md) | Demo video v2: the result on screen at second 8, under 90 seconds | accepted | 2026-11-26 |
| [0047](decisions/0047-final-measurement-pass.md) | Final measurement pass before submission | accepted | 2026-11-26 |
| [0048](decisions/0048-github-about-and-topics.md) | GitHub About, homepage and topics set while the repository is private | accepted | 2026-11-26 |
| [0049](decisions/0049-token-board-reasons.md) | The token board shows why each token got its verdict | accepted | 2026-11-26 |
| [0050](decisions/0050-gate-builds-contracts-first.md) | The gate compiles the contracts before the unit tests | accepted | 2026-11-26 |
| [0051](decisions/0051-dated-daily-counts.md) | Counts that grow every day carry their date | accepted | 2026-11-26 |
| [0052](decisions/0052-business-numbers-measured.md) | Business Potential quotes measured demand, integration size and free limits, with no price | accepted | 2026-11-26 |
| [0053](decisions/0053-read-verdict-in-browser.md) | The token page reads its verdict from the chain in the browser, without the Kawal API | accepted | 2026-11-26 |
| [0054](decisions/0054-phone-menu-mark-section-tags.md) | A phone menu, one mark everywhere, and section tags that name an interface | accepted | 2026-11-26 |
| [0055](decisions/0055-measure-again-26-nov.md) | Measure again on 26 Nov and keep the 25 Nov reading of outside use | accepted | 2026-11-26 |
| [0056](decisions/0056-leave-out-review-token-checks-26-nov.md) | Leave out the 16 token checks of 26 Nov and require the internal header on every live check | accepted | 2026-11-27 |
| [0057](decisions/0057-qie-wallet-first-and-qie-id.md) | List QIE Wallet first and name `.qie` names as QIE ID | accepted | 2026-11-29 |
| [0058](decisions/0058-kawal-guard-extension.md) | Kawal Guard: a browser extension that wraps the page's wallets with wrapProvider | accepted | 2026-11-29 |
| [0059](decisions/0059-stale-oracle-falls-back-to-a-trial-sale.md) | A stale oracle feed makes a guarded swap use a trial sale instead of refusing it | accepted | 2026-11-29 |
| [0060](decisions/0060-planned-prices-in-config.md) | Publish planned prices for the paid API, from config/pricing.json | accepted | 2026-11-30 |
| [0061](decisions/0061-attest-the-home-example-token-daily.md) | Attest the home page's example token every day, and date the attestation claim with "every day since" | accepted | 2026-11-30 |
| [0062](decisions/0062-guard-evidence-on-official-qie-dapps.md) | Record Kawal Guard on official QIE dApps with a stand-in wallet, and claim only what was reached | accepted | 2026-11-30 |
| [0063](decisions/0063-planned-prices-in-the-description.md) | Quote the planned prices in the Description, checked against config/pricing.json | accepted | 2026-11-30 |
| [0064](decisions/0064-phone-tap-targets-44px.md) | Every standalone link and button is at least 44 px tall on phones | accepted | 2026-11-30 |
| [0065](decisions/0065-security-and-trust-on-docs.md) | The docs page says what the contracts enforce, what depends on the server and what Kawal keeps | accepted | 2026-11-30 |
| [0066](decisions/0066-run-kawal-with-qie-wallet-itself.md) | Run Kawal with QIE Wallet itself, with a throwaway wallet counted as the project's own | accepted | 2026-11-30 |
| [0067](decisions/0067-telegram-bot-for-token-checks.md) | A Telegram bot answers token checks through the public API | accepted | 2026-11-30 |
| [0068](decisions/0068-plans-paid-in-qusdc-on-chain.md) | Paid plans are bought in QUSDC on chain through KawalPlans | accepted | 2026-11-30 |
| [0069](decisions/0069-plans-page-and-api.md) | Plans paid in QUSDC on chain: the plans API and the /plans page | accepted | 2026-11-30 |
| [0070](decisions/0070-agent-tools-badge-and-cli.md) | Agent tools that return unsigned transactions, an embeddable verdict badge and a command line | accepted | 2026-11-30 |
| [0071](decisions/0071-page-titles-and-a-summary-without-javascript.md) | Each page has its own title and a summary for readers without JavaScript | accepted | 2026-11-30 |
| [0072](decisions/0072-publish-the-sdk-to-npm.md) | Publish kawal-sdk to npm; the site keeps serving the same tarball | accepted | 2026-11-30 |
| [0073](decisions/0073-api-keys-for-paid-plans.md) | A paid plan unlocks an API key that multiplies the per-IP limits | accepted | 2026-11-30 |
| [0074](decisions/0074-telegram-watch-alerts.md) | The Telegram bot sends Kawal Watch alerts to a chat | accepted | 2026-11-30 |
| [0075](decisions/0075-pay-per-call.md) | Pay per call in QIE Stable Coin, for AI agents and anyone over the free limits | accepted | 2026-11-30 |
| [0076](decisions/0076-pay-per-call-over-mcp.md) | Pay per call over MCP: one transfer pays for one tool call | accepted | 2026-12-13 |
| [0077](decisions/0077-pay-per-call-only-for-a-call-that-succeeds.md) | Pay per call: a transfer is used up only by a call that succeeds | accepted | 2026-12-13 |
| [0078](decisions/0078-owner-second-wallet-is-internal.md) | The owner's second wallet is internal | accepted | 2026-12-13 |
| [0079](decisions/0079-swap-count-progress-on-disk.md) | The guarded-swap count keeps its progress on disk | accepted | 2026-12-14 |
| [0080](decisions/0080-patch-dependency-advisories.md) | Patch the open dependency advisories | accepted | 2026-12-14 |
| [0081](decisions/0081-code-scanning-alerts.md) | Answer the open code scanning alerts | accepted | 2026-12-14 |
| [0082](decisions/0082-sparse-healthchecks.md) | Check container health less often and more cheaply | accepted | 2026-12-16 |
| [0083](decisions/0083-pool-revives-stopped-forks.md) | Revive stopped preview forks and log why a fork exited | accepted | 2026-12-20 |

A new decision adds a file in `decisions/` and a row here.
