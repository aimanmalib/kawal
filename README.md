<p align="center"><img src="docs/hantar/img/logo.png" alt="Kawal logo" width="96" height="96"></p>

<h1 align="center">Kawal</h1>

<p align="center"><strong>Know what a transaction will do before you sign it on QIE.</strong><br><em>Tahu apa sesuatu transaksi akan buat sebelum anda menandatanganinya di QIE.</em></p>

<p align="center">A project by Aiman Malib, a diploma student in Malaysia, built for QIE Mainnet Hackathon 3.0<br>(Developer Infrastructure &amp; Tooling).</p>

<p align="center">
  <a href="https://github.com/aimanmalib/kawal/actions/workflows/ci.yml"><img src="https://github.com/aimanmalib/kawal/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-c4ef6a" alt="License: MIT"></a>
  <a href="https://mainnet.qie.digital"><img src="https://img.shields.io/badge/chain-QIE%20mainnet%201990-c4ef6a" alt="Chain: QIE mainnet 1990"></a>
  <a href="docs/MEASURED.md#tests"><img src="https://img.shields.io/badge/tests-746%20passing-c4ef6a" alt="Tests: 746 passing"></a>
  <a href="docs/MEASURED.md#contract-tests-and-coverage"><img src="https://img.shields.io/badge/contract%20coverage-100%25%20lines%20%2B%20branches-c4ef6a" alt="Contract coverage: 100% of lines and branches"></a>
  <a href="https://mainnet.qie.digital/address/0xf1Cb8268B40Cc6cb11B5eaa1D2A2c0489600C17A"><img src="https://img.shields.io/badge/mainnet%20contracts-4%20verified-c4ef6a" alt="Mainnet contracts: 4 verified"></a>
  <a href="https://www.npmjs.com/package/kawal-sdk"><img src="https://img.shields.io/npm/v/kawal-sdk?label=npm%20kawal-sdk&color=c4ef6a" alt="npm: kawal-sdk"></a>
  <a href="https://t.me/KawalQIEBot"><img src="https://img.shields.io/badge/Telegram-%40KawalQIEBot-c4ef6a" alt="Telegram: @KawalQIEBot"></a>
</p>

<p align="center">
  <a href="https://youtu.be/FXW3gpLDJcY"><b>▶︎ Demo video, 98 s</b></a> ·
  <a href="#judges-in-2-minutes-no-wallet">Judges in 2 minutes</a> ·
  <a href="docs/deck.pdf">Pitch deck (PDF)</a> ·
  <a href="https://kawal.sasateguh.com/judge">Live checks for judges</a> ·
  <a href="https://kawal.sasateguh.com">Live app</a> ·
  <a href="https://kawal.sasateguh.com/docs">Docs</a> ·
  <a href="https://t.me/KawalQIEBot">Telegram bot</a> ·
  <a href="#bahasa-melayu">Bahasa Melayu</a>
</p>

<p align="center"><a href="https://youtu.be/FXW3gpLDJcY"><img src="docs/hantar/img/video-thumb.jpg" alt="Kawal demo video, 98 seconds, on YouTube" width="560"></a></p>

- **For builders:** the transaction preview that QIE's public RPC lacks, as developer infrastructure: a REST API
  ([/docs](https://kawal.sasateguh.com/docs)), an npm SDK with a command line (`npm install kawal-sdk viem`), an MCP
  server for AI agents and the Kawal Guard extension; `KawalRouter` then enforces the preview's limits on chain.
- **Live app:** https://kawal.sasateguh.com
- **Verify it in five minutes:** https://kawal.sasateguh.com/judge
- **Telegram bot:** [@KawalQIEBot](https://t.me/KawalQIEBot): send a token address, get the same report as the site;
  send `/watch 0x…` (or a `.qie` name) and that wallet's Kawal Watch alerts come to the chat.
- **Kawal Guard** (browser extension): Kawal's preview before the wallet on dApps that never integrated Kawal, run with QIE Wallet 4.2.5 itself
  ([evidence](evidence/qie-wallet.md)).
- **New here?** [Kawal in five steps](docs/GUIDE.md), with screenshots ([Bahasa Melayu](docs/GUIDE.ms.md))
- **Pitch deck:** https://kawal.sasateguh.com/pitch ([PDF](docs/deck.pdf), built from [`deck/kandungan.json`](deck/kandungan.json))
- **Demo video:** https://youtu.be/FXW3gpLDJcY (1 min 38 s, English narration and subtitles); the same file is
  [`docs/hantar/video/kawal-demo.mp4`](docs/hantar/video/kawal-demo.mp4) and https://kawal.sasateguh.com/demo.mp4.
  Recorded on 29 Nov; on 30 Nov (UTC) the numbers scene and its narration were updated to four verified contracts,
  50 of 50 swaps previewed exactly and 745 tests (one more test was added later: 746 now). Music: Sascha Ende,
  ende.app (CC BY 4.0).
- **Contracts on QIE mainnet** (source verified on the explorer):
  [`KawalRouter`](https://mainnet.qie.digital/address/0xf1Cb8268B40Cc6cb11B5eaa1D2A2c0489600C17A) `0xf1Cb8268B40Cc6cb11B5eaa1D2A2c0489600C17A`,
  [`KawalAttest`](https://mainnet.qie.digital/address/0x8EcF03f81E14838Ba091eb99c0b535FA172FdDB7) `0x8EcF03f81E14838Ba091eb99c0b535FA172FdDB7`,
  [`KawalLens`](https://mainnet.qie.digital/address/0xe4Ac4F36bF64d9D3B5Bd0F0852433992D8f9B1C9) `0xe4Ac4F36bF64d9D3B5Bd0F0852433992D8f9B1C9`,
  [`KawalPlans`](https://mainnet.qie.digital/address/0x52897ccd297F936386023dEE270b5EA0a3EC03C8) `0x52897ccd297F936386023dEE270b5EA0a3EC03C8`
  (plans paid in QUSDC, from 30 Nov 2026).
  The same addresses are in [`config/mainnet.json`](config/mainnet.json) and on `/judge`.

![Preview of an unlimited approval with two warnings](docs/hantar/img/02-preview.png)

## Judges in 2 minutes (no wallet)

**Check every claim in one command.** From a clone, with Node 20 or later and nothing to install (no account, no key),
run `node scripts/check-claims.mjs`. It reads the addresses, transaction hashes and expected numbers from
`config/mainnet.json`, this README and `docs/MEASURED.md`, then checks on QIE mainnet that the four Kawal contracts have
code and verified source on the explorer, that the two refused buys were mined as reverts and the guarded buy went
through, and that `KawalRouter` holds at least as many `GuardedSwap` events as this README says went through. It also
checks that the live site and its MCP server (nine tools) answer, and that the test badge matches `docs/MEASURED.md`.
It prints one line per check with ✓ or ✗, then a total, and exits 1 if any check fails; reading the router's events
takes one to two minutes. A recorded run: [evidence/check-claims.md](evidence/check-claims.md).

1. **The gap:** open [/judge](https://kawal.sasateguh.com/judge). It asks a public QIE RPC endpoint for `eth_simulateV1`
   while you watch and shows the error -32601 it gets back.
2. **The preview:** the [home page](https://kawal.sasateguh.com) opens on a real preview of an unlimited approval with two
   danger warnings. Paste any transaction, token address or wallet to get your own.
3. **Refused on chain:** two buys `KawalRouter` refused on mainnet,
   [`0xf718d738…6c9ba4`](https://mainnet.qie.digital/tx/0xf718d738966af3b7e8fb153e14d500e02bb1bdea99060305f3670e80e86c9ba4)
   (tax above the limit) and
   [`0x048c5edc…d83c65`](https://mainnet.qie.digital/tx/0x048c5edc9c7b85338b6ea7a8c70b7f9cd7000f7ee7224ffa406e8c540bd83c65)
   (the trial sale failed).
4. **On other dApps:** load [Kawal Guard](https://kawal.sasateguh.com/docs#guard) in Chrome, Brave or Edge and send a
   transaction on QIE from a dApp such as QIE Dex: Kawal's preview opens before the wallet does, QIE Wallet included
   ([evidence](evidence/qie-wallet.md)).
5. **On Telegram:** send any QIE token address to [@KawalQIEBot](https://t.me/KawalQIEBot), or `/watch` a wallet to get
   its alerts in the chat.

## Judging criteria and where to check them

The hackathon FAQ weighs five criteria; the platform score sheet adds impact and presentation. Each row points at the
evidence, in this repository or live. [`/judge`](https://kawal.sasateguh.com/judge) has the same map with live checks.

| Criterion | What Kawal shows | Check it |
|---|---|---|
| Innovation (30%) | A preview QIE's public RPC cannot give: all five endpoints answer `eth_simulateV1` with -32601, so Kawal runs the transaction on a fresh fork of QIE mainnet. Checks are also enforced on chain, inside the swap. | [/judge](https://kawal.sasateguh.com/judge), [How it works](#how-it-works), [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) |
| Technical quality (25%) | Contracts with unit, fuzz and invariant tests and 100% line and branch coverage, offline API and SDK suites, browser tests on WebKit iPhone 13 and Chromium. Previews matched the 50 most recent swaps by other wallets to the unit. Every number is generated, not typed. | [Tests](#tests), [`docs/MEASURED.md`](docs/MEASURED.md#preview-accuracy-on-swaps-by-other-wallets), [`contracts/test`](contracts/test), [CI](.github/workflows/ci.yml) |
| User experience (15%) | One box takes an address, a token, a transaction or a `.qie` name; English and Malay; phone first. Guard shows the preview before the wallet on dApps that never integrated Kawal. | [Live app](https://kawal.sasateguh.com), [`docs/GUIDE.md`](docs/GUIDE.md), [`docs/DESIGN.md`](docs/DESIGN.md) |
| Mainnet integration (15%) | Four verified contracts, two buys refused on chain, token attestations every day, a plan contract that takes QUSDC, and a guarded swap signed in QIE Wallet itself. | [Mainnet evidence](#mainnet-evidence), [`evidence/qie-wallet.md`](evidence/qie-wallet.md), [`config/mainnet.json`](config/mainnet.json) |
| Business potential (15%) | Guard reaches people on dApps that never integrated Kawal; an SDK on npm, a REST API and an MCP server for wallets, dApps and AI agents; plans bought on chain through `KawalPlans` (live since 30 Nov, none bought yet). | [Business](#business), [/plans](https://kawal.sasateguh.com/plans), [90-day milestones](#milestones-we-commit-to-for-the-next-90-days) |
| Impact (score sheet) | Real use counted without the project's own traffic, and limits stated plainly. | [/stats](https://kawal.sasateguh.com/stats), [Limitations](#limitations) |
| Presentation (score sheet) | One deck source for `/pitch` and the PDF, a five-step guide with screenshots, decisions recorded. | [/pitch](https://kawal.sasateguh.com/pitch), [`docs/deck.pdf`](docs/deck.pdf), [`docs/DECISIONS.md`](docs/DECISIONS.md) |

## The problem

Wallets show a preview of a transaction by asking the chain to simulate it first. QIE's public RPC cannot do that:
all five endpoints answer `eth_simulateV1`, `debug_traceCall` and `trace_call` with error -32601, "the method … does
not exist/is not available", and a plain `eth_call` gives only a return value, with no balance changes, events or
trace (measured in [`docs/MEASURED.md`](docs/MEASURED.md#the-gap-transaction-simulation-on-qie-rpc)). The usual
safety tools do not support chain 1990 either: GoPlus and honeypot.is both refuse it
([evidence](evidence/other-tools-chain-1990.md)). So a person on QIE signs an approval
or a swap without seeing what it will do. A token that cannot be sold again looks the same as any other token until
it is too late.

QIE asked for this. On 1 Nov the QIE team wrote in its Discord ([message](https://discord.com/channels/1037992522284281916/1037997231216803860/1566437214769127515)): "Crypto needs better infrastructure. Who's building it?
Wallet security. Transaction monitoring. DeFi risk tools." Kawal's preview, token check and Guard are wallet security;
Watch is transaction monitoring; the guarded swap and the QIELend health check are DeFi risk tools.

## How it works

![Architecture](docs/architecture.png)

Kawal does four things:

- **Check:** for any token with a QIE Dex pair, buy a small amount, send it to a second wallet and sell it, on a fresh
  copy of the chain. Report the tax of each step, the facts read from the contract and the block it ran at.
- **Preview:** run any transaction on a fresh copy of QIE mainnet and say in plain words what leaves the wallet, what
  comes in, who gets permission to spend, and which of 16 rules it trips.
- **Enforce:** `KawalRouter` wraps a QIE Dex swap and reverts it on chain if the result is below the quoted minimum, if
  the token takes more tax than allowed, if the price is too far from the QIE Oracle, or if a small trial sale of the
  token fails in the same transaction.
- **Watch:** follow a wallet or a QIELend position without an account, and get alerts by web feed, signed webhook or
  Telegram.

A guarded swap, step by step:

```mermaid
sequenceDiagram
    autonumber
    participant W as Wallet or dApp (kawal-sdk, Kawal Guard or MCP)
    participant K as Kawal API
    participant F as Fresh fork of QIE mainnet
    participant R as KawalRouter on QIE mainnet
    W->>K: the transaction, before anyone signs
    K->>F: run it at the latest block
    F-->>K: balance changes, approvals, events, call trace
    K-->>W: plain-language preview, 16 warning rules, a quote with limits
    W->>R: the user signs the guarded swap with those limits
    R->>R: minimum out, tax cap, QIE Oracle bound, trial sale in the same transaction
    Note over R: any limit broken = the whole swap reverts on chain, nothing is lost but gas
```

More: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Design decisions: [`docs/DECISIONS.md`](docs/DECISIONS.md).

## QIE ecosystem integration

| Component | Role in Kawal | Address |
|---|---|---|
| QIE mainnet RPC (chain 1990) | Source of every fork; rotated over five endpoints | `rpc1mainnet.qie.digital` to `rpc5mainnet` |
| QIE Dex router and factory | Token board, trial buy and sell, guarded swaps | `0x08cd2e72e156D8563B4351eb4065C262A9f553Ef` (router) |
| QIE Oracle feeds | Fair value for the price check in `KawalRouter` and USD values in previews | `config/mainnet.json` `oracle` |
| QIELend markets | Health factor, liquidation price and alerts on `/lend` and in Watch | `config/mainnet.json` `lend` |
| QUSDC (QIE Stable Coin) | `KawalRouter` values it at one dollar in the oracle check; guarded swaps buy it; it is the home page's first token to check, and the daily job attests its verdict on chain | `0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5` |
| QIE ID (`.qie` names) | Read only: type a `.qie` name instead of an address on `/approvals`, `/lend` and `/watch` | `0x9aab56e7727af53A3131985BFB16d845319b7bdc` (zone contract) |
| QIE Wallet | Found by its EIP-6963 id `me.qiewallet` (as QIE Wallet 4.2.5 announces itself) and listed first when you connect; Guard and a guarded swap were run with QIE Wallet itself ([`evidence/qie-wallet.md`](evidence/qie-wallet.md)) | `config/mainnet.json` `qieWallet` |
| QIE Wallet MCP | Kawal's MCP server is meant to run next to it: the wallet MCP reads balances and names, Kawal previews | `mcp.qie.digital` |
| QIE explorer | Contract ABIs for decoding; links for every block and transaction | `mainnet.qie.digital` |

The judging page gives bonus points for five QIE components (QIE Wallet, QIE, QIE ID, QIE Dex and the oracles); Kawal uses all five. QIE ID is QIE's
name service ([id.qie.digital](https://id.qie.digital/)): its own app pays into
`0x15a98EC8E602EA40B186A51755EAb362D0AE7b51`, whose `zoneAddress()` returns the zone contract above, so a name minted
there is the name Kawal reads. QIE's own QIE Wallet MCP uses the same words: its `qie_resolve_name` tool turns
"QIE ID (`yourname.qie`)" into an address ([listing](https://github.com/qieadmin/qie-wallet-mcp-listing)).

Every address lives in [config/mainnet.json](config/mainnet.json); the code reads it, nothing is hard-coded.

## Mainnet evidence

Every transaction below was sent by the project's own wallets and is marked internal. By 29 Nov, `KawalRouter` had
taken 35 calls: 33 went through and 2 were refused. On 30 Nov QIE Wallet signed 2 more, so the chain now holds 35
`GuardedSwap` events, all from the project's own wallets (the count `/stats` shows).

- A guarded buy that went through:
  [`0xc392bd3c…fa502c`](https://mainnet.qie.digital/tx/0xc392bd3c1aeefb362067a7f736c7741f47ee41f4666f14471d59302622fa502c).
- Two buys `KawalRouter` refused, mined as reverts: `TaxTooHigh` on the "Tax" fixture
  ([`0xf718d738…6c9ba4`](https://mainnet.qie.digital/tx/0xf718d738966af3b7e8fb153e14d500e02bb1bdea99060305f3670e80e86c9ba4)) and
  `SellProbeFailed` on the "Trap" fixture
  ([`0x048c5edc…d83c65`](https://mainnet.qie.digital/tx/0x048c5edc9c7b85338b6ea7a8c70b7f9cd7000f7ee7224ffa406e8c540bd83c65)).
- The same "Trap" token bought without the trial sale, then a plain sale that fails: what the router prevents.
- QIE Dex token verdicts published to `KawalAttest` by the attester wallet, each with the hash of its report: once
  on 17 Nov and daily since 25 Nov ([counted](docs/MEASURED.md#token-verdicts-attested-on-chain)); each token page
  links its latest attestation. First daily run: [evidence/attestations-2026-11-25.md](evidence/attestations-2026-11-25.md).
- **Preview accuracy on other people's swaps:** the 50 most recent swaps that wallets outside the project sent to the
  QIE Dex router, each previewed by Kawal's engine on a fork of the block before it, matched what the chain did to the
  unit, 50 of 50 (median and largest deviation 0 bps). Most of them trade QIE or wrapped QIE against QUSDC; the table
  lists each one ([measured](docs/MEASURED.md#preview-accuracy-on-swaps-by-other-wallets),
  [`scripts/measure-accuracy.ts`](scripts/measure-accuracy.ts)).
- `KawalPlans` deployed in block 12282245 with its settings read back from the chain; no plan bought yet
  ([evidence/plans.md](evidence/plans.md)).
- 20 guarded swaps from the demo wallet, each sent exactly as the live site quoted it: all 20 delivered the amount
  the preview showed, to the unit ([measured](docs/MEASURED.md#guarded-swaps-on-mainnet),
  list in [evidence/swaps.md](evidence/swaps.md)).

**Check the two refusals yourself.** The explorer shows only "Error" for a reverted transaction. Replaying each buy
with `eth_call` at the block before it, on any public endpoint, returns the router's own error (Foundry's `cast`):

```sh
RPC=https://rpc1mainnet.qie.digital
for tx in 0xf718d738966af3b7e8fb153e14d500e02bb1bdea99060305f3670e80e86c9ba4 0x048c5edc9c7b85338b6ea7a8c70b7f9cd7000f7ee7224ffa406e8c540bd83c65; do
  cast call --rpc-url $RPC --block $(( $(cast tx $tx blockNumber --rpc-url $RPC) - 1 )) --from $(cast tx $tx from --rpc-url $RPC) \
    --value $(cast tx $tx value --rpc-url $RPC) $(cast tx $tx to --rpc-url $RPC) $(cast tx $tx input --rpc-url $RPC)
done
```

The first answers `execution reverted, data: 0xa800cbe8…05dc…01f4`, which is `TaxTooHigh(1500, 500)` in
[`KawalRouter`](contracts/src/KawalRouter.sol): a measured tax of 15.00% against the 5.00% limit. The second answers
`0x8b6d9e5d`, which is `SellProbeFailed()`: the trial sale in the same transaction failed.

The counts above are measured in [`docs/MEASURED.md`](docs/MEASURED.md#project-transactions-on-mainnet).
Full lists with gas and balances: [evidence/mainnet.md](evidence/mainnet.md) (deployment and swaps) and
[evidence/attestations.md](evidence/attestations.md) (verdicts). The same scripts were first run end to end on a
local fork: [evidence/dry-run.md](evidence/dry-run.md).

## Tests

- 746 tests pass on a clean checkout: 138 contract tests (unit, fuzz and invariant) with 100% line and branch
  coverage of `contracts/src` (332/332 lines, 98/98 branches), and 608 for the API, web app and SDK. The invariant "the router holds no QIE, token or approval
  after any call" has 0 violations. Source: [`docs/MEASURED.md`](docs/MEASURED.md).
- The API, SDK and web app have offline test suites (recorded fixtures, no network), and browser tests run on
  WebKit (iPhone 13) and Chromium.

Run them:

```sh
pnpm install
pnpm gate                # lint, types, offline tests, contract tests, translation keys
pnpm e2e                 # browser tests
pnpm e2e:guard           # the Kawal Guard extension, loaded into Chromium
bash scripts/fork-tests.sh   # contract tests on a fork of QIE mainnet (needs network)
```

CI runs `pnpm gate` on every push and pull request ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) and packs
the SDK tarball. How to contribute: [`CONTRIBUTING.md`](CONTRIBUTING.md).

**Checked and attacked:** forge fuzz and invariant tests try to leave QIE, tokens or approvals inside the router
([`contracts/test`](contracts/test)); CodeQL scans every push ([`.github/workflows/codeql.yml`](.github/workflows/codeql.yml));
independent red-team reviews of the repository, the live site, the Description and the video ran before submission and
their findings were fixed ([`docs/BUILD-LOG.md`](docs/BUILD-LOG.md)); the preview was replayed against the 50 most recent
outside swaps ([`docs/MEASURED.md`](docs/MEASURED.md#preview-accuracy-on-swaps-by-other-wallets)).

## For developers: SDK, API and MCP

```ts
import { wrapProvider } from 'kawal-sdk';
// Every transaction on QIE opens a Kawal preview before the wallet sees it.
// If Kawal does not answer in 15 s, the wallet keeps working (fail-open).
const provider = wrapProvider(window.ethereum, { lang: 'en' });
```

- **SDK:** `npm install kawal-sdk viem` ([npm](https://www.npmjs.com/package/kawal-sdk), [examples](examples)). The site
  serves the same package too: `npm install https://kawal.sasateguh.com/sdk/kawal-sdk-0.1.0.tgz viem`.
- **API:** `POST /v1/simulate`, `GET /v1/token/:address`, `POST /v1/swap/quote` and more, described at
  [/docs](https://kawal.sasateguh.com/docs) and [/openapi.json](https://kawal.sasateguh.com/openapi.json).
- **Telegram:** send a token address to [@KawalQIEBot](https://t.me/KawalQIEBot) and it answers with the same report as
  the site, in English or Malay ([`apps/api/src/bot/telegram.ts`](apps/api/src/bot/telegram.ts)). `/watch <address or
  name.qie>` sends that address's Watch alerts (a new approval, tokens or QIE sent out, a low QIELend health) to the
  chat with a link to the transaction; `/watches` lists them and `/unwatch` stops them
  ([`apps/api/src/bot/watches.ts`](apps/api/src/bot/watches.ts), [decision 0074](docs/decisions/0074-telegram-watch-alerts.md)).
- **Guardrails for AI agents:** an agent previews with the MCP tools, which never sign, then swaps through `KawalRouter`,
  which reverts on chain whatever breaks the limits it was quoted; it can pay per call from its own wallet (below).
- **Pay per call:** over the free limits, an agent or script can pay for one more call with its own wallet: send
  0.01 QUSDC to the treasury and put the transaction hash in `x-kawal-payment`. A rate-limited answer (429) says what
  to pay and where; each transfer pays for one call ([decision 0075](docs/decisions/0075-pay-per-call.md),
  [mainnet proof](evidence/pay-per-call.md)).
- **MCP:** `https://kawal.sasateguh.com/mcp` gives AI agents nine tools that never sign: they preview a transaction,
  check a token, read its on-chain attestation, list approvals and plans, and return unsigned transactions (a guarded
  swap quote, approval revokes) for the user's own wallet to sign.
- **Badge:** `https://kawal.sasateguh.com/badge/token/<address>.svg` shows a token's verdict on any page, from the
  report Kawal already has; it never starts a check of its own.
- **Command line:** `npx kawal-sdk check <token address>` prints the report;
  `preview --from … --to … --data …` previews a transaction ([`packages/sdk/src/cli.ts`](packages/sdk/src/cli.ts)).

## Kawal Guard: the preview on other dApps, with no change to the dApp

![Kawal Guard opening its preview over the QIE Dex stake page, before the wallet](docs/hantar/img/guard-qiedex.png)

*The official QIE Dex stake page, 29 Nov 2026: staking 0.01 QIE opened Kawal's preview first. Captured with a stand-in
wallet that cannot sign; nothing was sent.*

**Tried on official QIE dApps** (29 and 30 Nov 2026 UTC; one run each; a stand-in wallet that cannot sign, nothing
was sent; written by [`scripts/guard-on-dapps.ts`](scripts/guard-on-dapps.ts), method and screenshots in
[`evidence/guard-dapps.md`](evidence/guard-dapps.md)):

| dApp | Transaction | Kawal's preview before the wallet |
|---|---|---|
| QIE Dex, stake page | Stake 0.01 QIE | Yes, after 11 s |
| QIE Dex, swap page (Native Swap) | Wrap 0.01 QIE into WQIE | Yes, after 7 s |
| QIE Bridge | Bridge 1 QIE from QIE Mainnet to BSC | Yes, after 9 s |
| QUSDC Stable, mint page | Lock 1 wrapped USDC as collateral (its first step, an approval) | Yes, after 5 s |
| QIELend, borrow page | Borrow 1 QUSDC | No: the page's Content-Security-Policy blocks calls to the Kawal API, so Guard said the preview was unavailable and let the request go on |

For QUSDC Stable and QIELend the stand-in showed the dApp a real holder's public address, read only, so the dApp
enabled its button; the stand-in holds no key for it. Not reached, so not claimed: QIE ID ("Buy now" asks for an
email sign-in before any wallet request) and the QIE Dex token creator (it accepts MetaMask only).

**With QIE Wallet itself** (QIE Wallet 4.2.5, 30 Nov 2026, one run per step, a throwaway wallet counted as the
project's own; written by [`scripts/qie-wallet-test.ts`](scripts/qie-wallet-test.ts), method and screenshots in
[`evidence/qie-wallet.md`](evidence/qie-wallet.md)): Kawal found QIE Wallet through EIP-6963 and connected to it. On
the QIE Dex stake page, Kawal's preview opened 7 s after Stake while QIE Wallet had no request; "Continue to wallet"
then opened QIE Wallet's own signing screen for the same call. A guarded swap of 0.01 QIE for QUSDC was signed in QIE
Wallet ([`0x6d711b…3bba`](https://mainnet.qie.digital/tx/0x6d711b1bbf96a78e5e61df25d874a7672d281676d5e7a6ec7a9c8dd294c63bba)):
0.001682 QUSDC previewed, 0.001682 delivered.

| Kawal's preview first, with QIE Wallet connected | Then QIE Wallet's own signing screen, after "Continue to wallet" |
|---|---|
| ![Kawal Guard's preview over the QIE Dex stake page with QIE Wallet connected](evidence/qie-wallet/qie-wallet-guard-dex-stake.webp) | ![QIE Wallet's Sign Transaction screen for the same 0.01 QIE stake](evidence/qie-wallet/qie-wallet-after-continue.webp) |

Kawal Guard is a browser extension built from the same `wrapProvider`. Its page script runs before the page's own
code and wraps every wallet the page can find: `window.ethereum`, `window.qie` (QIE Wallet sets both) and each wallet
that announces itself through EIP-6963. A transaction sent on QIE mainnet opens Kawal's preview first. "Cancel" gives
the dApp the usual user-rejected error (4001) and the wallet is never asked; "Continue to wallet" sends the same
request on. Other methods and other chains pass straight through, and if Kawal does not answer in 15 s the
transaction goes on with a notice.

- **Install:** download [`kawal-guard-0.1.0.zip`](https://kawal.sasateguh.com/guard/kawal-guard-0.1.0.zip), unzip
  it, open `chrome://extensions`, switch on Developer mode and press "Load unpacked" (Chrome, Brave, Edge). The same
  steps in English and Malay: [/docs](https://kawal.sasateguh.com/docs#guard).
- **Source:** [`packages/sdk/src/guard.ts`](packages/sdk/src/guard.ts) (the wrapping) and
  [`packages/sdk/guard/`](packages/sdk/guard) (manifest, icons, English and Malay texts); built by
  `pnpm --filter kawal-sdk run pack:guard <dir>`, the same zip every time for the same source.
- **Tests:** on four official QIE dApps as above, the preview opening on QIE Dex, QIE Bridge and QUSDC Stable (stand-in
  wallet, the Kawal API calls marked internal), with QIE
  Wallet 4.2.5 ([`scripts/qie-wallet-test.ts`](scripts/qie-wallet-test.ts)), unit tests in
  [`packages/sdk/test/guard.test.ts`](packages/sdk/test/guard.test.ts), and
  [`e2e-guard/guard.spec.ts`](e2e-guard/guard.spec.ts), which loads the unpacked extension into Chromium and drives a
  dApp page that contains no Kawal code (`pnpm e2e:guard`).
- **Not done yet:** it is not in the Chrome Web Store, it does not wrap the old `send`/`sendAsync` methods some
  older dApps still call, it does not run inside frames (a dApp shown in an iframe), and it has not been tried with
  QIE Wallet's phone app.
- **Where it cannot help:** wallets the page reaches outside the browser (WalletConnect, phone wallets), and dApps
  whose Content-Security-Policy blocks calls to the Kawal API, such as QIELend: there Guard says the preview is
  unavailable and the transaction goes on to the wallet.

## Fixtures we deployed

Two test tokens are part of the deployment, so the router can be shown working on mainnet: "Kawal Fixture Tax (test,
do not buy)" takes a fixed transfer tax, and "Kawal Fixture Trap (test, do not buy)" cannot be sold by anyone but the
deployer. Only Kawal's own wallets and `KawalRouter` can hold them. They are labelled as tests everywhere; if one shows
on the token board it carries a "Kawal test token" tag; and every transaction with them is marked internal.

## Related work

- [revoke.cash](https://revoke.cash) lists and revokes approvals; it does not support chain 1990. Kawal's
  `/approvals` does the same job on QIE.
- honeypot.is tests whether a token can be sold, on other chains (it answers "Invalid chain" for 1990), as a closed
  service. Kawal runs its test in the open and enforces it on chain inside the swap. GoPlus answers "The main chain is
  not supported" for 1990 ([evidence](evidence/other-tools-chain-1990.md)).
- Tenderly and Rabby preview transactions on chains whose RPC supports simulation. Kawal brings a preview to a chain
  whose RPC does not.

No code from these projects is used; Kawal is written new in this repository.

## Limitations

- Guarded swaps are a beta with a size limit set in the config; a bug found now means a new contract and a config
  switch, because the deployed contracts cannot be changed.
- An attestation is the verdict at the block of its report; the token can change after that block.
- A preview is a simulation at one block. The real transaction can meet a different chain.
- The trial sale proves a token could be sold by `KawalRouter` in that transaction; a token can change its rules
  later or treat other sellers differently.
- The price check trusts the QIE Oracle feeds.
- Only swaps sent through `KawalRouter` are enforced; other swaps are only previewed.
- QIE bills about half of the gas limit when a call uses less. The first 20 measured swaps were quoted with a fixed
  limit and billed 401150 gas each, about twice what they ran. Quotes now ask for the preview's gas plus 50%: the 5
  swaps sent that way were billed 182177 each ([`docs/MEASURED.md`](docs/MEASURED.md#guarded-swaps-on-mainnet)). A
  swap whose gas grows by more than that margin between quote and signing runs out of gas and is refused.
- Telegram alerts come from the bot reading each Watch feed every 15 s (`watch.pollSeconds` in
  [`config/telegram.json`](config/telegram.json)), so they reach the chat up to 15 s after the web feed. A chat watches
  at most 5 addresses and gets at most 3 alerts per round, the rest as one line per address. Every bot subscription
  comes from the bot's network, so all chats share the API's daily subscriptions per network; when they run out the
  bot says so and points to the Watch page.
- Kawal Guard previews only what a browser wallet sends: not WalletConnect or phone wallets, and not on a dApp whose
  Content-Security-Policy blocks calls to the Kawal API (QIELend), where it says so and lets the transaction go on.
- The SDK waits 15 s for an answer (`timeoutMs`), above the 9.1 s p95 preview time measured on mainnet. A slower
  answer lets the transaction go on to the wallet without a preview, unless `failClosed` is set.

More: [`docs/SECURITY.md`](docs/SECURITY.md), section "What Kawal does not protect against". On the site,
[/docs#trust](https://kawal.sasateguh.com/docs#trust) sums up what the contracts enforce, what depends on Kawal's
server and what Kawal keeps.

## Business

Every number here comes from [`docs/MEASURED.md`](docs/MEASURED.md), section "Business: demand, integration cost
and free limits", written by `scripts/measure-business.ts`.

- **Need, from our own token board on 29 Nov 2026 (UTC):** a small buy through QIE Dex could not get 9 of the 20
  tokens with a QIE Dex pair: 6 pools hold almost none of the token, and for 3 no pool with `WQIE` or `QUSDC` holds
  enough for a trial buy.
  20 of 20 are marked "Check before buying"; 16 have no verified source code; 13 have one address holding more
  than 50.00% of the supply, not counting the pool.
- **Cost to integrate:** the example that previews every signature in a dApp is 9 lines of `kawal-sdk`
  ([`examples/preview-before-sign.ts`](examples/preview-before-sign.ts)); checking a token before a buy is 8. Neither
  the examples nor the SDK send an API key or a secret, and no account is needed.
- **How it reaches people:** Kawal Guard opens the preview on dApps that never integrated Kawal (QIE Dex, QIE Bridge
  and QUSDC Stable above), so reaching users does not wait for partners; the SDK is for the dApps and wallets that want the
  preview built in.
- **Who would pay:** wallets and dApps on QIE that want previews and token checks above the free limits, and teams
  running AI agents that call the MCP server. Wallets already
  pay for this layer elsewhere: Consensys bought Wallet Guard for MetaMask
  ([announcement](https://consensys.io/blog/consensys-acquires-wallet-guard-to-enhance-metamask-security)) and Phantom
  bought Blowfish ([announcement](https://phantom.com/learn/blog/phantom-acquires-blowfish)). Kawal
  Guard already opens before QIE Wallet does.
- **What we ask from QIE:** one conversation with the QIE Wallet team about showing Kawal's preview inside its signing
  screen through `kawal-sdk` (the Wallet plan below).
- **What is free during the beta, per IP address** (`config/limits.json`): 30 previews a minute, 1 fresh token
  check a minute (others come from a cache at most 30 minutes old), 10 swap quotes a minute, 20 approval,
  transaction and QIELend lookups a minute each, and 10 new wallet watches a day.
- **Prices** ([`config/pricing.json`](config/pricing.json)), paid in QUSDC on chain through
  [`KawalPlans`](https://mainnet.qie.digital/address/0x52897ccd297F936386023dEE270b5EA0a3EC03C8) on
  [/plans](https://kawal.sasateguh.com/plans) since 30 Nov 2026: the payment goes straight to the project's treasury and
  the contract records the date a plan is paid until. During the beta the free limits apply to every request without a
  key. A wallet whose plan is active signs one message on /plans and gets an API key, shown once; requests that send it in
  the `x-kawal-key` header get every per-IP limit multiplied by the plan's figure (10× Builder, 50× Wallet) until the
  plan's paid time ends. Kawal stores only the key's SHA-256 hash
  ([decision 0073](docs/decisions/0073-api-keys-for-paid-plans.md)).

  | Plan | For | Price | What it adds |
  |---|---|---|---|
  | Free | People and small dApps | 0 | Everything on the site; the API without a key at the limits above |
  | Builder | dApps, bots and AI agents | 25 QUSDC a month | 10× the free limits (daily watch subscriptions included), carried by an API key |
  | Wallet | Wallets, launchpads and DEX front ends | 250 QUSDC a month | 50× the free limits, a fork node of its own and the preview inside the signing screen |
- **Running cost:** the site, the API and the token board run on one small server.

## Milestones we commit to for the next 90 days

Each one is counted on QIE mainnet (`GuardedSwap` events of `KawalRouter`) or on the public `/stats` page, and
the project's own wallets and requests are left out. A target is five times the real use measured so far,
rounded up to a multiple of ten; where real use is still zero, the target is a stated minimum. Measured values
and targets: [`docs/MEASURED.md`](docs/MEASURED.md), section "Targets for the next 90 days", written by
`scripts/measure-milestones.ts` and measured again on submission day.

| Milestone | Measured now | Target in 90 days |
|---|---|---|
| Wallets outside the project that made a guarded swap | 0 | 10 (minimum) |
| Guarded swaps by wallets outside the project | 0 | 10 (minimum) |
| Previews and token checks served outside the project | 0 | 100 (minimum) |
| Downloads of `kawal-sdk` from the site | 2 | 10 |

A refused swap reverts and leaves no event, so refusals are not counted here; they show in the explorer as
failed calls to the router.

## Roadmap

1. Kawal Guard in the Chrome Web Store, so installing it is one click instead of developer mode.
2. Pay per call inside `kawal-sdk` and the MCP tools, so an agent can pay for a call from its own wallet without
   writing the transfer itself (the API side is live: [decision 0075](docs/decisions/0075-pay-per-call.md)).
3. The preview inside QIE Wallet's signing screen, offered to the QIE Wallet team through `kawal-sdk`.

## Install and run

Needs Node 22, pnpm and Foundry.

```sh
pnpm install
pnpm --filter @kawal/api dev     # API on a local port, forks QIE mainnet with anvil
pnpm --filter @kawal/web dev     # web app
```

Settings (addresses, rules, limits, translations) are files in [config](config). Deployment: [deploy](deploy).

## AI disclosure

I'm Aiman Malib, a diploma student in Malaysia and the only person behind Kawal. I build with AI coding agents (Claude Code) that run on my own server.
The hackathon FAQ encourages AI-assisted development. For Kawal, I chose the problem, set the rules every part follows
(both languages, every number measured, no invented users) and decided what to build and when. AI planning sessions
wrote the specification under those rules, and separate AI review sessions challenged the design before and during the
build. The agents wrote the code from that specification, with its tests and documentation. I registered for the event
and paid for the mainnet deployment. I pay for the server Kawal runs on, I can explain the architecture, and I am
responsible for this project. Every claim here can be checked on QIE mainnet at /judge. The narration in the demo video
is an AI clone of my own voice.

Tools and how to check each claim: [`AI_USAGE.md`](AI_USAGE.md); policy note:
[`docs/hantar/POLISI-AI.md`](docs/hantar/POLISI-AI.md). Who to contact: [LinkedIn](https://www.linkedin.com/in/aimanmalib),
[X @aimanmalib_](https://x.com/aimanmalib_).

## Privacy

Kawal has no accounts and keeps no user transactions. It counts use per day and per kind (a token check also keeps
the token address) for `/stats`; it does not store IP addresses or request bodies. The app has no analytics and loads
nothing from third-party servers. The Telegram bot keeps no messages. For token checks it
counts each chat's checks in memory for one minute to limit them. For `/watch` it keeps what the alerts need: the chat
id, the address, the Watch subscription and the chat's language, until `/unwatch` or until the chat blocks the bot.

## License

[MIT](LICENSE)

## Bahasa Melayu

Kawal menunjukkan apa sesuatu transaksi akan buat sebelum anda menandatanganinya di rantaian QIE.
RPC awam QIE tidak boleh mensimulasi transaksi, jadi dompet tidak dapat memberi pratonton.
Kawal menjalankan transaksi anda pada salinan baharu QIE mainnet dan menerangkannya dalam bahasa biasa.
Ia menyemak token QIE Dex dengan membeli, memindah dan menjual sedikit pada salinan rantaian itu.
Untuk tukaran, kontrak `KawalRouter` membatalkan tukaran yang lebih buruk daripada pratonton.
Ia juga menyenaraikan dan membatalkan kelulusan lama, dan memantau dompet atau kedudukan QIELend.
Pembangun boleh memakai SDK, API dan pelayan MCP untuk ejen AI.
Sambungan pelayar Kawal Guard membuka pratonton sebelum dompet di dApp yang tidak pernah memasang Kawal, tanpa mengubah dApp itu; diuji sekali setiap satu di
halaman stake QIE Dex, balutan QIE ke WQIE di halaman swap QIE Dex dan QIE Bridge (dompet ujian yang tidak boleh menandatangan, tiada
apa dihantar), dan bersama QIE Wallet 4.2.5 sendiri: pratonton dibuka sebelum skrin tandatangan QIE Wallet, dan satu tukaran terkawal
ditandatangani dalam QIE Wallet ([`evidence/qie-wallet.md`](evidence/qie-wallet.md)).
Ia menggunakan kelima-lima komponen QIE dalam bonus penjurian: QIE Wallet (disenarai dahulu bila menyambung), QIE
mainnet, QIE ID (nama `.qie`), QIE Dex dan QIE Oracle, serta QIELend.
Laman: https://kawal.sasateguh.com (Inggeris dan Bahasa Melayu).
Panduan pengguna baharu: [Kawal dalam lima langkah](docs/GUIDE.ms.md).
Semak dakwaan mainnet utama dengan satu arahan, dari klon, dengan Node 20 ke atas dan tanpa memasang apa-apa:
`node scripts/check-claims.mjs` (contoh larian: [evidence/check-claims.md](evidence/check-claims.md)).

**Perniagaan** (angka dari `docs/MEASURED.md`, bahagian "Business"): pada 29 Nov 2026 (UTC), belian kecil melalui
QIE Dex tidak dapat membeli 9 daripada 20 token di papan token kami (6 kolam hampir kosong; bagi 3 lagi, tiada kolam dengan WQIE atau QUSDC yang cukup isi untuk belian cubaan); 20 daripada
20 ditanda "Semak sebelum membeli". Contoh dApp yang memapar pratonton bagi setiap tandatangan hanya 9 baris
`kawal-sdk`, tanpa kunci API dan tanpa akaun. Percuma semasa beta bagi setiap alamat IP: 30 pratonton dan 1 semakan
token baharu seminit. Harga dalam QUSDC (`config/pricing.json`), dibayar di rantaian melalui `KawalPlans` di `/plans` sejak
30 Nov 2026 (belum ada belian); dompet dengan pelan aktif menandatangani satu mesej di `/plans` dan menerima kunci API: Builder 25 QUSDC sebulan untuk
had 10×, kunci API dan webhook; Wallet 250 QUSDC sebulan untuk had 50× dan nod fork sendiri.
