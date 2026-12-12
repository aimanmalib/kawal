# Build log

Short, dated notes on what was built and verified. Times are UTC.

## 2026-12-12 — Pull request template file name

- The pull request template is back at `.github/pull_request_template.md` (lower case), the name the repository's
  own checks look for; GitHub reads either name, so contributors see the same template.

## 2026-11-30 — Pay per call in QIE Stable Coin; one-command claim check; README diagram and roadmap

- Decision 0075: a request over the free limits passes them once when `x-kawal-payment` carries the hash of a recent,
  successful transfer of 0.01 QUSDC to the plans treasury; the hash is stored so a transfer pays for one call only. Kawal
  signs nothing. Five tests: each refusal reason, the single use, the 429 payment terms and the switch.
- Live proof (`scripts/pay-per-call-proof.ts`, `evidence/pay-per-call.md`): the project's demo wallet paid the treasury
  on QIE mainnet; the first call carrying the hash passed with `x-kawal-paid`, the second answered 402 `used`. The first
  transfer, sent with viem's gas estimate (21584 from QIE's `eth_estimateGas`), ran out of gas and reverted; the resend
  with a 100000 limit used 52162. The proof script now sets its own limit.
- `scripts/check-claims.mjs`: from a clone, with Node 20 or later and nothing installed, it reads the addresses, hashes
  and expected numbers from `config/mainnet.json`, the README and `docs/MEASURED.md` and checks them on QIE mainnet. A
  run at `c3ba89c` passed 15 of 15 in 48 s (`evidence/check-claims.md`); an earlier run printed ✗ for the four
  verified-source checks while the explorer answered 502, which is why the evidence says to run it again later. Its
  requests to the site carry the internal header, so a judge running it is not counted as use. Four offline tests
  cover its parsing helpers.
- README: a sequence diagram of the guarded swap, a short roadmap, and a "Checked and attacked" summary. The file passed
  500 lines, the build rules' limit, so the fixture tokens moved into Mainnet evidence and repeated lines went (498).
- Tests measured again at `207fe03`: 755 (138 forge, 617 vitest), nine more than before (the five pay-per-call tests
  and the four claim-check tests). The README, the Description and the deck quote 755; the deck was reprinted.

## 2026-11-30 — AI disclosure names the author's part

- An independent review read the old disclosure ("AI planning sessions wrote the specification … the agents wrote the
  code") as close to the event's disqualification for "minimal developer contribution". The author approved a new text
  that also says what he did: chose the problem, set the rules every part follows, decided what to build and when, and
  can explain the architecture. It replaced the one disclosure in all its places in both languages; the tests that hold
  them equal (`apps/web/test/deck.test.ts`, `e2e/who-built.spec.ts`) passed, and the live /judge, home page and /pitch
  show it in English and Malay.
- `/v1/stats` hung for over a minute after the deploys tonight, and the home page showed 41 guarded swaps by the project.
  After a restart the counter rescans the router's events from its deploy block: 64 reads, since the public RPC allows
  at most 10000 blocks a read and answers 5000 in about 10 s. Each request that arrived during that scan started another
  from the same block, so ranges were counted twice. Now one scan runs at a time and starts at boot. Read straight from
  the chain (64 reads, 673 s): 35 `GuardedSwap` events, all from the project's own wallets. A cold scan still takes
  minutes after a restart; keeping its progress on disk is the next step.

## 2026-11-30 — Lessons kit applied: README header, Guard wording, thumbnail, independent review, stats correction

- The README header leads with the demo video (98 s), the judges' path and the deck PDF, with a thumbnail that opens the
  video; the lessons kit's entry check now passes that rule. The same 1280×720 thumbnail, made from the video's warnings
  scene, is the YouTube video's custom thumbnail (the plain `maxresdefault.jpg` URL serves it). The 29 Nov cut is private
  on YouTube (signed out: login required), and the changelog and build log no longer link it.
- "Any dApp" and "every dApp" became "dApps that never integrated Kawal" in the README (5 places) and on the site (5 texts
  in each language), as the Limitations section says; the Watch page names Telegram alerts and /docs says what a Telegram
  watch keeps. No regex lookbehind in the built web app or SDK bundles (older Safari fails to parse it).
- An independent review scored the entry against the official rubric (7.8 of 10 before the component bonus) and named
  the gains taken here: open with the infrastructure, name who pays (Consensys bought Wallet Guard on 3 Jul 2024, Phantom
  bought Blowfish on 19 Nov 2024; both announcements read), and explain the test tokens on /judge.
- Stats correction: `/v1/stats` counted one Watch subscription from outside the project on 30 Nov. It was this session's
  own live test of `/watch` through @KawalQIEBot, which calls the public API without the internal header in production.
  That one count was removed from the usage store at 19:15 (a copy of the store was kept), so /stats again shows real use
  only. The 2 SDK and 2 Guard downloads counted the same day could not be traced to the project and were left as counted.

## 2026-11-30 — Telegram watch alerts; the bot's data narrowed; 745 tests

- Decision 0074: @KawalQIEBot takes `/watch`, `/watches` and `/unwatch`. The bot subscribes through `POST /v1/watch`
  like the /watch page, reads each subscription's feed every 15 s and sends at most 3 alerts per chat per round. 15
  tests in `apps/api/test/telegram-watch.test.ts`, one of them through the real `/v1/watch` routes.
- The bot container mounts only `bot/` under the data folder; `deploy/deploy.sh` creates it before the containers
  start. The rendered compose file shows `kawal-api` and `kawal-watch` on the data folder and `kawal-bot` on `bot/`.
- Tests measured at `6ef5e66`: 745 (138 forge, 607 vitest; the API suite from 456 to 471).
- The README said the bot sends no alerts and keeps no chat ids; both lines now describe the watch. The /docs text for
  `GET /v1/plans` no longer says KawalPlans is not deployed.
- Guard on more QIE dApps (`scripts/guard-on-dapps.ts stable-lock lend-borrow`, 18:04): on QUSDC Stable the preview
  opened before the wallet 5 s after "Lock", for the dApp's first transaction (an approval of wrapped USDC to its vault). On
  QIELend the page's Content-Security-Policy blocked Guard's call to the Kawal API; Guard showed its notice and passed
  the request to the stand-in wallet, which refused it. QIE ID asks for an email sign-in before any wallet request.
- GoPlus and honeypot.is asked about QUSDC on chain 1990 at 18:19: "The main chain is not supported" and "Invalid
  chain"; both answered USDC on Ethereum (`evidence/other-tools-chain-1990.md`).
- Demo video, final cut: the narration's numbers line and the Guard line regenerated in the same voice, then checked
  by a speech-to-text pass ("… 50 of 50 swaps previewed exactly and 745 tests"); the MCP request on screen sends
  `content-type` and `accept`, without which `/mcp` answers 415 and 406. Video and audio 97.6 s, -16.5 LUFS, peak
  -3.0 dBTP; served as `/demo-8f8ade62e1c2.mp4`; on YouTube, unlisted with subtitles: https://youtu.be/FXW3gpLDJcY.

## 2026-11-30 — API keys for paid plans; every contract branch covered

- Decision 0073: `GET /v1/keys/challenge` hands out a Sign-In with Ethereum message tagged with an HMAC and an expiry;
  `POST /v1/keys` checks the tag, the EIP-191 signature, a single-use nonce and the account's active plan on
  KawalPlans, then returns a key once and keeps its SHA-256. A live key multiplies every per-IP limit by the plan's
  `limitsTimes`; an unknown or ended key answers 401. `keys.enabled` in `config/limits.json` turns it off. Tests: 16
  for the key routes; the plans and docs browser tests passed in English and Malay, WebKit and Chromium.
- Branch coverage of `contracts/src` from 87.76% (86/98) to 100% (98/98), statements 501/501, 138 forge tests, with
  `contracts/src` unchanged. Six of the twelve branches were already run: forge records only the first constructor
  revert in a test that expects a revert, so those tests were split one check per test.
- The accuracy script repeated the server's engine options; both now call `engineOptions()`, and the repository guard
  passes again.
- Tests measured at the merged commit: 730 (138 forge, 592 vitest). A first measuring run failed in the API suite
  while the host was under heavy load; the second, at the same commit, passed.
- The demo video (the 29 Nov cut) went on YouTube, unlisted with subtitles; it was made private once the final cut
  replaced it (https://youtu.be/FXW3gpLDJcY, next entry).

## 2026-11-30 — Preview accuracy on swaps by other wallets

- `scripts/measure-accuracy.ts` took the 50 most recent successful swaps that wallets outside the project sent to the
  QIE Dex router (blocks 12155450 to 12281937), previewed each with Kawal's engine on a local fork of the block before
  it, and compared the sender's predicted changes with the real receipt. 50 of 50 matched to the unit; median and
  largest deviation 0 bps; none had an earlier transaction in its block on the same pair or sender (15:27; an earlier
  full run gave the same). The fork's next block takes the real block's timestamp, or the router's deadline check
  reverts; the native QIE side is read from the call trace, which all five endpoints answer.
- Checked by hand against two receipts read with `cast`: the sender's transfers equal the table's "on chain" column.
- The Description, README and the Description check now quote it (the check ties "matched 50 of the 50" to its line in
  `docs/MEASURED.md`, with a test). Most swaps in the sample trade QIE or wrapped QIE against QUSDC; the table lists
  each one.

## 2026-11-30 — kawal-sdk 0.1.0 on npm

- Published at 15:11 from the author's npm account; the owner approved the login and the 2FA prompt from a phone
  (decision 0072). npm answered 202 ("being processed") and showed a placeholder version, `0.0.0-stage`, until it
  pointed `latest` at 0.1.0 about two minutes later.
- Checked from an empty folder: `npm install kawal-sdk viem` installed 0.1.0, `kawal-sdk` and `kawal-sdk/registry`
  imported, the registry named KawalPlans, `LICENSE` was in the package, and `npx kawal-sdk help` ran.
- The docs page, README, SDK README, examples, `llms.txt` and the Description install from npm now; the site still
  serves the same package as a tarball. Deployed `002858c` at 15:17; `/docs` shows `npm install kawal-sdk viem`.
- Release `v0.2.0` on GitHub lists what came after the submission.

## 2026-11-30 — After an independent review: page titles, the measured gap, refusals anyone can replay

- An independent review of the repository and the live site (14:00–14:17) scored the entry and listed what still cost
  points. Fixed the same evening:
  - Every page answered with the title "Kawal" and an empty `#root`, so readers without JavaScript, AI tools among
    them, saw nothing. Each page now has its own title, description and `<html lang>`, and the server writes a short
    summary into `#root` with links and the contracts (decision 0071).
  - The Description said a wallet "cannot simulate" on QIE, though `eth_call` works; it now says what is missing.
    `scripts/measure-gap.ts` asks all five endpoints for `eth_simulateV1`, `debug_traceCall` and `trace_call`, with a
    plain `eth_call` as the control: at 14:42, 5 of 5 answered -32601 to each of the three, and 5 of 5 answered
    `eth_call`.
  - The explorer shows only "Error" for the two refused buys. Replayed with `eth_call` at the block before each, they
    return `TaxTooHigh(1500, 500)` and `SellProbeFailed()`; the README now has the command.
  - "Plans are paid on chain" read as if plans had been bought; none has. The Description, README, presentation and
    `/judge` say they can be bought, and that none has been yet.
  - `evidence/plans.md`: the KawalPlans deployment and its settings, read back from the chain (no events: no plan
    bought).
- CodeQL scans the TypeScript and the workflows on every push, next to CI.
- Deployed `759b50e` at 14:29: `/llms.txt` answers, and `/judge` lists all four contracts (checked in WebKit on an
  iPhone 13 screen, with no console errors on 14 pages).
- Before the next deploy: the full browser suite on the new tree, 165 passed and 2 failed; the home page quotes the
  first endpoint's whole answer to `eth_simulateV1`, which the new gap table had shortened. With the whole answer kept
  in every cell, the home, judges, titles and accessibility suites passed (25 of 25) and `pnpm gate` passed.

## 2026-11-30 — KawalPlans on mainnet, agent tools, badge and command line; the submission

- `KawalPlans` deployed at block 12282245 and source verified on the explorer:
  `0x52897ccd297F936386023dEE270b5EA0a3EC03C8` (decision 0068). Read back from the chain: token QUSDC, treasury the
  deployer, period 2,592,000 s (30 days), prices 0, 25 and 250 QUSDC. `GET /v1/plans` and `/plans` show it
  (decision 0069).
- `deploy/plans-notify.sh` reads the `Subscribed` events every ten minutes and sends one notice for each payment.
  Tried on a fork of QIE mainnet: a test account funded with QUSDC bought a plan and the script printed one notice for it.
- The MCP endpoint went from five tools to nine (`kawal_guarded_swap_quote`, `kawal_revoke_approvals`,
  `kawal_token_attestation`, `kawal_plans`), none of which signs; a verdict badge at `/badge/token/<address>.svg`; the
  `kawal` command in the SDK (decision 0070).
- Measured at `0d4f1f5`: 659 tests (123 forge, 536 vitest); contract line coverage 100% (332/332) with KawalPlans.
  The full browser suite on the merged tree: 165 passed.
- Deployed `afb9b6c` at 13:47. Checked live: `/v1/plans` names the contract, QUSDC and 30 days; the QUSDC badge says
  "No problems found"; `tools/list` on `/mcp` returns nine tools; the site's SDK tarball carries the `kawal` command
  and `kawal help` runs.
- The submission was sent at about 13:00 with the repository public; tag `v0.1.0` marks what was sent. At 14:02 the
  Description on the platform was replaced with the one in `docs/hantar/HANTAR.md` (the form stays editable until the
  deadline) and read back from the profile page.
- README: a table from each judging criterion to its evidence. Its Tests section still quoted 91 contract tests from
  before KawalPlans; it now gives the measured counts. `llms.txt` maps the project for AI readers and is served at
  `/llms.txt`. CHANGELOG 0.2.0.

## 2026-11-30 — The Telegram bot @KawalQIEBot

- A token address sent to [@KawalQIEBot](https://t.me/KawalQIEBot) gets the site's report back: verdict and reasons in
  English or Malay, measured tax, the attestation block and the report link (decision 0067). It runs as `kawal-bot`,
  long-polls Telegram and asks the public API, so its checks count as use; its token comes from the host's keys
  folder and reaches no other container.
- Tried before deploying from the owner's Telegram account against a local run marked internal: `/start` answered in
  443 ms, the QUSDC address with "No problems found", 0.00% tax at each step and the attestation block in 1.5 s, and
  "hello" with how to send an address.

## 2026-11-30 — Kawal with QIE Wallet itself; Guard's dialog under a strict Content-Security-Policy

- Kawal was run with QIE Wallet 4.2.5 (decision 0066, `scripts/qie-wallet-test.ts`, `evidence/qie-wallet.md`):
  Kawal found QIE Wallet through EIP-6963 and connected; on the QIE Dex stake page Kawal Guard's preview opened 7 s
  after Stake while QIE Wallet had no request, and "Continue to wallet" opened QIE Wallet's own signing screen for the
  same call; a guarded swap of 0.01 QIE for QUSDC was signed in QIE Wallet and delivered the previewed 0.001682 QUSDC
  (`0x6d711b…3bba`). The throwaway wallet is listed in `kawal.internalWallets`.
- Guard's dialog lost its styles on pages whose Content-Security-Policy allows no inline styles, Kawal's own site
  among them; it now uses a constructed stylesheet. A new test in `e2e-guard/guard.spec.ts` failed before the change
  and passes after it.
- The Description, README, deck and presentation date the router count (35 calls by 29 Nov) instead of reading it as
  a running total.
- The full end-to-end run caught two faults in the wide header from earlier the same day: the current-page "Docs" and
  "For judges" links lost the accent background that the other places' pill has (contrast 1.11), and in Malay with a
  wallet connected the places no longer fitted at 1280 px (483 px needed, 470 px free). The pill now has its background
  and the header links are 10 px instead of 12 px apart at the edges; `a11y.spec`, `swap.spec` and `menu.spec` pass.
- `/judge`: the mainnet row now names the run with QIE Wallet, and the business row says how Guard reaches people and
  what is planned in QIE Stable Coin.

## 2026-11-30 — Security and trust on the docs page

- On wide screens the header row now shows "For judges" and "Docs" beside the language switch; before, they were only
  in the phone menu and the footer, so a judge on a computer saw neither in the header. The docs link is called "Docs"
  ("Dokumentasi" in Malay) instead of "Developers". `e2e/menu.spec.ts` checks both links at 1056 and 1440 px in both
  languages, with the header row still fitting.
- `/docs` has a "Security and trust" section (decision 0065): what Kawal's contracts enforce on chain whatever the
  server does, what depends on the server (previews and token checks; wallets keep working when it does not answer
  within the SDK's 15 s), and what Kawal keeps. Each sentence restates `docs/SECURITY.md` or the README, in English
  and Malay, and links to `docs/SECURITY.md`; the attester wallet is listed with an explorer link.
- The daily attestation run of 30 Nov attested 21 tokens, QUSDC included; `docs/MEASURED.md` now counts 138
  attestations over 21 tokens, one run every day since 25 Nov.

## 2026-11-29 (30 Nov in Malaysia) — Fixes from an independent review of the submission claims

- The attestation reader showed nothing true while it caught up: after a restart it published each span as it read it,
  so an RPC error half way left token pages on the 17 Nov verdicts for up to 10 minutes. It now shows no attestation
  until one read has reached the chain head, and retries 15 s after a failed read (`attest.retrySeconds`), from where it
  stopped.
- Texts now say only what was shown: the Guard runs were once each, on the QIE Dex stake page, a QIE-to-WQIE wrap on
  the QIE Dex swap page and QIE Bridge, with a stand-in wallet; `/docs` no longer names wallets it was not recorded
  with; frames are listed as not covered. The guarded swap reverts below the quoted minimum (the preview less the
  allowed slippage), as the deck already said.
- "No pool with WQIE or QUSDC" was wrong for 3 tokens: their pools exist but hold too little for a trial buy. The token
  page, the board legend, `measure-business` and the README and deck now say so.
- The home page says the oracle comparison gives way to the trial sale when the feed is more than a day old (the QIE
  feed was 36 h old today); WETH and WBNB left the swap menu because QIE Dex has no pool from QIE to them.
- The first attestation run in `measure-mainnet` is labelled as the 17 Nov run, not read as the total.
- The Guard table is written by a tracked script, `scripts/guard-on-dapps.ts` (one run: 11 s, 7 s and 9 s).

## 2026-11-29 (30 Nov in Malaysia) — Guard on official QIE dApps, QUSDC attested daily, phone tap targets

- Kawal Guard was driven on official QIE dApps with a stand-in wallet that cannot sign (decision 0062): the QIE Dex
  stake page, the QIE Dex Native Swap (wrap) and QIE Bridge each opened Kawal's preview before the wallet was asked,
  after 7 to 11 s, and nothing was sent after Cancel (`scripts/guard-on-dapps.ts`). QUSDC Stable, QIE ID and the token creator were not reached and
  are listed as such in `evidence/guard-dapps.md`.
- The daily attestation job now also attests QUSDC, the home page's first token to check (`attest.alsoAttest`,
  decision 0061); the texts say the job has attested token verdicts every day since 25 Nov, and the gate checks
  every day from then on.
- The Description quotes the planned prices, checked against `config/pricing.json` (decision 0063), and one ask of QIE.
- Standalone links and buttons are at least 44 px tall on phones (`tap.css`, decision 0064): 0 under 44 px on seven
  pages in WebKit iPhone 13, from 7 on `/`, 40 on `/judge`, 3 on `/swap` and 3 on `/tokens`. "Who it is for" has no
  icon boxes.
- The home page's picture of a refused buy was taken again from `/swap` (`scripts/render-home-shot.ts`): it now reads
  "753,117.501639 KTRAP" and gives the reason in plain words, as the live page does.
- Texts write "QIE Dex" and "QIE Stable Coin", as the organiser does. Revert strings quoted from the chain keep their
  spelling.
- Five merged branches left by the coding agents were deleted on GitHub before the repository opens (0 commits ahead
  of `main`); their last commits stay in `main`: f2bdbbe, e5f5506, ee3a254, c62bd7e, fa5f495.
- `kawal-api` gets twice the default CPU weight (`cpu_shares: 2048`, the 0.75 cap unchanged).

## 2026-11-30 — /pitch shows its slide pictures on the live site

- The image build copied the deck's text but not `deck/img`, so `/pitch` on the live site showed no slide pictures.
  `.dockerignore` and the `Dockerfile` now carry `deck/img`; a live check found 4 pictures loaded on `/pitch` and no
  broken image on `/`, `/judge`, `/docs`, `/tokens`, `/stats` or `/swap`.
- Slide 4 ("What works today") shows Kawal Guard over the Qiedex stake page (test wallet, nothing sent).
- The README quotes QIE's own QIE Wallet MCP listing, which calls `.qie` names "QIE ID".

## 2026-11-30 — Planned prices, red-team fixes, the use slide measured again

- Planned prices for the paid API live in `config/pricing.json` (Builder 25 QUSDC and Wallet 250 QUSDC a month, free for
  people, nothing charged during the beta) and are quoted by the README and the deck's business slide
  ([0060](decisions/0060-planned-prices-in-config.md)).
- Red-team fixes: a preview from a sender with no QIE for gas says how to see what the transaction would do
  (`assumeFunded`); `GET /mcp` from a browser goes to `/docs#mcp`; the README lists QUSDC (`isStable` on the router);
  on phones the standalone links and the header controls are 44 px tap targets (26 small targets on the home page
  became 6).
- `measure-milestones` ran again on 29 Nov at 16:48 UTC (no outside use yet; targets unchanged) and the use slide
  carries that date.
- Checks: `pnpm gate` (API 379); browser tests for the header, home, accessibility, pitch and docs; live checks.

## 2026-11-29 — Fixes from an independent review: stale oracle feed, wallets on the token page, plain refusals

- QIE's QIE/USD oracle feed went 27 hours without an update, so every guarded buy was refused with `OracleStale`.
  A stale feed now makes the quote use a trial sale with the oracle check off, and `/swap` says why
  ([0059](decisions/0059-stale-oracle-falls-back-to-a-trial-sale.md)); a live quote from the demo wallet succeeded.
- The token page asks the public RPC what an address is first: a wallet gets a note with links to its approvals and
  QIELend position, a contract that is not a token gets a note with a link to preview a call, and a token gets the
  check as before.
- `/swap` says each router refusal in a plain sentence with the error name as a small tag; R09 gives the oracle age
  in hours; `wrapProvider` passes a request straight through when the wallet cannot say its chain.
- Kawal Guard is on the home page ("Who it is for") and in the judge page's "Try it" path, and the README shows it
  on the official Qiedex stake page (stand-in wallet, nothing sent). The README gained "Judges in 2 minutes".
- `.gitleaksignore` records two false positives (the public QUSDC address in recorded API answers).
- Checks: `pnpm gate` (SDK 27, web 73, API 376, forge); the full browser suite, then the affected specs again after
  the last fix (63 passed); live checks on an iPhone 13 (WebKit) and desktop Chromium.

## 2026-11-29 — The demo video shows Kawal Guard and has a music bed

- `docs/hantar/video/kawal-demo.mp4` is now 97.6 s: a new scene after the SDK and MCP one shows a dApp page with no
  Kawal code, then the Kawal Guard dialog opening before the wallet (`scripts/capture-guard.ts`, the unpacked
  extension in Chromium, a live API answer recorded with the internal header). One new narration line in the same
  cloned voice; the other ten lines are the audio already used. The name card says "Diploma student · Malaysia".
- A CC BY 4.0 music bed (Sascha Ende, ende.app) sits 12.9 LU under the voice, ducked by it; the credit is under the
  home page video, in the README and in the video description. Checks on the final file: audio = video = 97.6 s,
  −16.5 LUFS, peak −2.9 dBTP; the new line read back by speech-to-text as written.
- `/docs` says Kawal Guard runs in Chrome, Brave and Edge on a computer.

## 2026-11-29 — Kawal Guard, QIE Wallet listed first, `.qie` names named as QIE ID

- **Kawal Guard** (`packages/sdk/src/guard.ts`, extension shell in `packages/sdk/guard/`, decision
  [0058](decisions/0058-kawal-guard-extension.md)): a Manifest V3 browser extension that wraps every wallet a page can
  reach (`window.ethereum`, `window.qie`, EIP-6963 announcements) with `wrapProvider`, so a transaction on QIE opens
  Kawal's preview on any dApp before the wallet does. `scripts/build-guard.mjs` writes the same zip for the same
  source; the image build serves it at `/guard/kawal-guard-0.1.0.zip`, and `/stats` counts its downloads like SDK
  downloads. `/docs` has a new first section with the download and four install steps in English and Malay.
- The SDK's dialog now names tokens and spenders from the answer's `names` map ("Unlimited approval of QUSDC to …")
  instead of shortened addresses.
- **QIE Wallet** is found by its EIP-6963 id `me.qiewallet` (read from QIE Wallet 4.2.5's page script) and listed
  first with a "QIE's own wallet" tag; with no wallet the note links to it. **QIE ID**: the event page's "QIE ID" card
  now links to id.qie.digital, QIE's name service; its app pays into `0x15a98EC8…`, whose `zoneAddress()` is the zone
  contract Kawal already reads `.qie` names from (`apps/api/test/live/qie-id.live.test.ts`). README, Description, deck
  and `/docs` now list the five bonus components (decision [0057](decisions/0057-qie-wallet-first-and-qie-id.md)).
- Checks on this tree: `pnpm gate` passed (SDK 26, web 71 and API 374 vitest tests, forge contract tests, i18n 824
  keys); `e2e-guard/guard.spec.ts` loads the unpacked extension into Chromium and drives a dApp page with no Kawal
  code (5 tests, previews recorded from the live API with the internal header); the live QIE ID test passed.

## 2026-11-29 — The builder is named as a student, the QIE parts are listed, a security policy is added

- The one AI disclosure (README, `AI_USAGE.md`, `docs/hantar/POLISI-AI.md`, `/judge`, `/pitch` and the deck's team
  slide, in English and Malay) and the team role now say the builder is a diploma student in Malaysia and the only
  person behind Kawal, instead of "solo founder". The README header line says the same. The deck was rebuilt from
  `deck/kandungan.json` (`docs/deck.pdf`, same 11 slides).
- The Description in `docs/hantar/HANTAR.md` now names the QIE parts Kawal uses (QIEDEX, QIE Oracle feeds, QIELend,
  `.qie` names, the five mainnet RPC endpoints) and says the MCP server sits next to the official QIE Wallet MCP.
  Team Name: "Kawal (solo student)".
- `SECURITY.md` says how to report a security problem privately and what it covers; `CONTRIBUTING.md` points to it.
  The pull request template moved to `.github/PULL_REQUEST_TEMPLATE.md`.
- Checks on this tree: `pnpm gate` passed (SDK 19, web 69 and API 374 vitest tests, forge contract tests); browser
  tests `who-built`, `pitch` and `home-story` on an iPhone 13 (WebKit) and desktop Chromium.

## 2026-11-28 — One line under the home heading says who Kawal is for

- The home page now says, right under its heading, who it is for: people who swap on Qiedex, and the wallets and dApps
  that ask them to sign. The words live in `config/i18n` as `web.home.for` (English and Malay) and use an existing text
  style; no new CSS or component. `e2e/home-story.spec.ts` checks the line in both languages on an iPhone 13 (WebKit),
  at 320 px and at 1440 px, with nothing scrolling sideways.

## 2026-11-27 — Submission material regenerated from the current commit

- The form sheet, the participant's step list and the briefing were rebuilt from `docs/hantar/HANTAR.md`, `docs/MEASURED.md`
  and `docs/deck.pdf` at this commit, so they quote 553 tests, a 3.9 s median preview and 20 attestations a day since
  25 Nov instead of the 25 Nov figures. The deck handed to the participant is byte for byte `docs/deck.pdf`.
- The step list now starts with the YouTube upload (Public or Unlisted, not made for kids), then the repository going
  public, the one-time-code login and the form in the order of its fields. No app, config or contract changed and
  nothing was deployed.

## 2026-11-23 — Demo video rebuilt with the shared video engine

- `docs/hantar/video/kawal-demo.mp4` is now the engine's `video/demo.mp4`, copied byte for byte; `video/JANA.json`
  records its SHA-256, the engine version, the voice and the hash of each narration line. Same nine lines, same cached
  speech (no new speech made), same scenes: 153.0 s, 1920×1080, 30 fps, -16.5 LUFS, peak -3.2 dBTP.
- `kawal-demo.srt` is made from the subtitle clips of `video/index.html` (50 cues, last ends at 2:25.07).
  `SKRIP-VIDEO.md` describes the new build steps.

## 2026-11-23 — Demo video source

- `video/` is the source of the demo video for the shared video engine: the nine narration lines with their existing
  speech (no new speech made), film timings, the scenes ported from the first video, and real screenshots of the
  live app (decision 0034). The engine's composition check passes; the rebuilt video file comes in a later step.

## 2026-11-23 — AI usage file

- `AI_USAGE.md` at the root: tools and what each was used for, what AI does not do, limits; every statement points
  to a file or command in this repository (decision 0033). Linked from the README `## AI disclosure` section.

## 2026-11-17 — Contracts on QIE mainnet

- Rehearsal on a fork of block 11968897 passed (`scripts/contracts-dry-run.sh`), then `scripts/deploy-contracts.sh`
  was rehearsed on a second fork with throwaway wallets before the real run (decision 0026).
- Mainnet run 10:31 to 10:35 UTC: Lens, Attest, Router (block 11969166), the two fixture tokens with their pools,
  the four evidence scenarios (statuses `1`, `0`, `0`, `1 1 0` as expected) and the team wallet transfer; all
  internal. Addresses in `config/mainnet.json`, every transaction in `evidence/mainnet.md`.
- `scripts/verify-contracts.sh`: all five contracts verified on the QIE explorer.

## 2026-11-15 — kawal-sdk 0.1.0

- `packages/sdk`: API client, `wrapProvider` with a bilingual preview dialog (fail-open after 8 s, `failClosed`
  option) and `kawal-sdk/registry` (viem chain, addresses and ABIs generated from `config/mainnet.json`), decision 0018.
- The packed tarball installed into an empty project loads from both `import` and `require`; the dialog passes in
  WebKit iPhone 13 and Chromium at 320 px, with a token symbol that is an HTML tag shown as plain text.
- Served at `/sdk/kawal-sdk-0.1.0.tgz`; two examples in `examples/`.

## 2026-11-15 — A4, network status and usage counts

- Watch A4: when a token's check verdict gets worse, every watched address still holding it is alerted (decision 0017).
- `GET /v1/status` and `/status`: each RPC endpoint's height and latency, oracle feed ages, QIEDEX vs oracle price.
- `GET /v1/stats` and `/stats`: public requests counted per day, internal traffic left out; guarded swaps will come
  from the router's events once it is on mainnet. Both pages are linked from the footer.

## 2026-11-15 — QIELend health and the A3 alert

- `GET /v1/lend/:owner` (address or `name.qie`) and the `/lend` page: supplies, borrows, health factor, the QIE price
  that would start liquidation, and an "if QIE moves X%" slider worked out in the browser (decision 0016).
- Recorded at 02:53 UTC from mainnet block 11913755: a real QIELend borrower (supplies WQIE, borrows QUSDC) read with
  `test/record-lend.ts`. Kawal's sums give collateral − borrowed = 1,960.48 USD, the same as the comptroller's own
  `getAccountLiquidity`; health 2.27; liquidation if QIE falls to 0.0679 USD (lending oracle price 0.1539 USD).
- Watch A3: QIELend health under 1.25 or a shortfall, checked with the market alerts every 5 minutes.

## 2026-11-15 — Approvals list and revoke

- `GET /v1/approvals/:owner` (address or `name.qie`): explorer getLogs split on full pages, current values at one
  block, R01–R04 shared with the preview, age, the exact revoke transaction (decision 0014). `/approvals` page with
  revoke previewed through `POST /v1/simulate` before the owner signs; the home box sends names there.
- Live check at 01:23 UTC (`test/live/approvals.live.test.ts`): a QIEDEX user at block 11912298 had 9 open and 7
  cleared approvals; revoking the first was previewed on an anvil fork (success, approval set back to zero).
  `qkulk75527.qie` resolved through the registry; an unregistered name answered 404.

## 2026-11-15 — Guarded swap quote and /swap (beta)

- `POST /v1/swap/quote` and `GET /v1/swap/config` (buys, QIE → token): measure the KawalRouter call on a fork,
  choose the limits (PRD 4.10), preview the exact call; `/swap` page with oracle acknowledgement, R16 freshness
  check and preview against actual (decision 0013). Closed until `kawal.router` is set.
- `scripts/swap-fork-e2e.sh` run once at 00:12 UTC, fork of block 11911137: 1 QIE → QUSDC measured 146536 base
  units, floor 145070, oracle limit 593 bps (measured deviation 493 bps, acknowledgement asked), sent and
  delivered 146536 (status 1); the tax and trap fixtures were both refused in the quote (`SellProbeFailed`) and the
  sent transactions reverted (status 0). Table in `evidence/swap-fork.md`.

## 2026-11-15 — Deploy and evidence scripts, fork rehearsal, security draft

- `contracts/script/Deploy.s.sol` (Lens, Attest, Router, both fixture tokens, 5 QIE liquidity each, attester and demo
  funding) and `contracts/script/Evidence.s.sol` (four scenarios, refused calls mined as reverts), sharing their wiring
  with the fork tests (decision 0012). Offline guard tests `test/unit/Scripts.t.sol`.
- Rehearsal run by hand with `scripts/contracts-dry-run.sh` at 23:49 UTC on a local fork of block 11910725 with
  throwaway wallets: 11 deploy transactions succeeded; evidence: guarded buy succeeded, taxed buy refused
  `TaxTooHigh(1500, 500)`, trap buy with trial sell refused `SellProbeFailed()`, trap buy without it succeeded and the
  plain sell reverted; all receipt statuses as expected (`evidence/dry-run.md`).
- Fork suite re-run after the refactor (`scripts/fork-tests.sh`): 8 passed at blocks 11906665 and 11910724.
- `docs/SECURITY.md` draft: threat model, self-review checklist, findings and fixes, limits.

## 2026-11-15 — Fixture token, invariant and fork tests, coverage

- `contracts/src/KawalFixtureToken.sol` (demo token: fixed receive and sell lists, optional burned tax; decision
  0011) with unit and fuzz tests on the mock DEX, including KawalRouter refusing the taxed buy and the trial sell.
- Invariant suite `contracts/test/invariant`: KawalRouter holds nothing after random buys, sells and swaps
  (64 runs × 40 calls, 0 violations).
- Fork suite `contracts/test/fork` run by hand with `scripts/fork-tests.sh` at 23:27 UTC: KawalRouter and both
  fixtures deployed on a local fork at the pinned block 11906665 and the latest block 11910380; 8 tests passed
  (`evidence/fork.md`). Nothing was sent to mainnet.
- `node scripts/measure-coverage.ts` writes the coverage section of `docs/MEASURED.md`.

## 2026-11-15 — KawalAttest and KawalLens contracts

- `contracts/src/KawalAttest.sol` (permissionless attestations, verdict 1..3, never moves back in block) and
  `contracts/src/KawalLens.sol` (batched token facts, allowances, pairs, feeds, static multicall; capped reads);
  decision 0009. `forge test` without fork: 27 new unit and fuzz tests (256 runs each) passed, no fork used.

## 2026-11-15 — Web app (home, preview, token check, token board)

- `apps/web`: Vite + React, static build. Pages `/`, `/tx`, `/token/<a>`, `/tokens`; English/Malay switch from
  `config/i18n`; wallet discovery by EIP-6963 with an injected-provider fallback and `wallet_addEthereumChain` for
  1990 (decision 0007, design in `docs/DESIGN.md`).
- Browser smoke suite `e2e/smoke.spec.ts` (Playwright 1.58.0, API answered from `e2e/fixtures`, hand-written test
  data): 8 tests × WebKit iPhone 13 + desktop Chromium, 16 passed at 22:02 UTC, including no sideways scroll at
  320 px and token names shown as text.

## 2026-11-15 — Token check and board

- `GET /v1/token/:a` (buy → transfer → sell on a fork, static facts, verdict from config, `reportHash`, 30-minute
  cache, `?fresh=1` once a minute per IP) and `GET /v1/tokens` (QIEDEX pools with WQIE or a stable); decision 0006.
- Live suite recorded by hand at 21:27 UTC (`KAWAL_RECORD=1 … test/live/token.live.test.ts`, block 11908390),
  4 tests passed: the WQIE-pool token measured 0/0/0 bps buy/transfer/sell tax (verdict 2 from static facts),
  QUSDC 0/0/0 bps (verdict 1), WQIE itself has no route, and the board listed 20 tokens.

## 2026-11-15 — Warning rules R01–R16

- `config/rules.json` (exactly R01–R16, levels and thresholds) with English and Malay text; rules engine in
  `apps/api/src/rules`; every `POST /v1/simulate` answer carries translated warnings (decision 0005).
- Live suite re-recorded by hand at 20:58 UTC (`KAWAL_RECORD=1 … test:live`, anvil 1.8.7, block 11907895), 4 tests
  passed. On that block the 1 QIE → QUSDC swap raised R08 (4.92% below the QIE Oracle value) and R11 (router
  source not verified); the unlimited QUSDC approval raised R01 (danger) and R04; the failing swap raised R10.

## 2026-11-14 — Preview engine and POST /v1/simulate

- `apps/api/src/engine`: preview on a fork (balances before/after, impersonation, receipt, call trace), decoding
  (built-in ABIs, verified explorer ABIs cached in SQLite, common signatures), USD values, limited mode, answer
  cache and per-IP rate limit; route `POST /v1/simulate` (decision 0004).
- Live suite run once by hand at 20:44 UTC: `pnpm --filter @kawal/api test:live` (anvil 1.8.7). A 1 QIE →
  QUSDC QIEDEX swap previewed at block 11907667 received 146536 QUSDC base units (0.146536 QUSDC) over 8 calls,
  gas 120253; the same swap with an impossible minimum reverted with `INSUFFICIENT_OUTPUT_AMOUNT`; an unlimited
  QUSDC approval to the router was listed with the spender's code and verification state; a sender with no QIE
  and no `assumeFunded` was answered "insufficient funds". 6 tests passed (including the pool suite).
- Offline suite replays those recorded replies (`test/fixtures/simulate-live.json`).

## 2026-11-14 — API skeleton and anvil pool

- `apps/api`: Fastify app with health and language routes, validated config loader, English/Malay messages,
  bounded anvil pool (decision 0003).
- Offline suite: `pnpm --filter @kawal/api test` (recorded anvil replies).
- Live suite run once by hand: `pnpm --filter @kawal/api test:live` — two forks of QIE mainnet started from
  `config/mainnet.json`, two parallel jobs reset to the latest block and answered chain id `0x7c6`; the canonical
  CREATE2 deployer address had no code in the fork, as on mainnet. 2 tests passed in 13.9 s.
