# Security

> This is a written self-review made while building Kawal. It is not an external review, and Kawal makes no claim
> beyond what is listed here and checked by the tests named in each row.

Kawal has two halves: contracts on QIE mainnet (`contracts/src`) and a web service that previews transactions on a
local fork (`apps/api`). Both are covered below, then the limits.

## Contracts

All contracts: Solidity 0.8.28, `evm_version = "shanghai"`, no owner, no proxy, no admin function, no
`selfdestruct`. The swap router takes no fee; the only contract that takes money is `KawalPlans`, for the paid plans.
Nothing can be changed after deployment; a bug means a new contract and a config switch that hides the page that uses
it, never a fix in place.

| Threat | Answer in the code | Checked by |
|---|---|---|
| Re-entrancy and token callbacks | `buy`, `sell` and `swap` are `nonReentrant` (OpenZeppelin `ReentrancyGuard`). A token that calls back during a transfer or a trial sell hits the guard and the whole call reverts. | Hostile token tests `test/unit/KawalRouterHostile.t.sol` |
| Balance or approval left in the router | Every call measures balance differences, sends the whole output to `to`, refunds unused input to `msg.sender`, and sets each approval to QIE Dex back to 0 with `forceApprove`. `receive()` only accepts QIE from WQIE and the QIE Dex router. | Invariant suite `test/invariant` (no QIE, token or approval left after random buys, sells and swaps, both on success and on revert); `_assertClean` in fork tests |
| Fake path | Path length 2 or 3, no zero address, no repeated hop, first ≠ last, `path[0]` = WQIE for `buy` and last = WQIE for `sell`, and every hop must be an existing pair of the QIE Dex factory. | Unit tests of the `BadPath` cases |
| Oracle manipulation and staleness | The fair value uses the QIE oracle feeds (USD), not pool prices. A feed older than `maxOracleAge` reverts `OracleStale`; a non-positive answer or a token without a feed reverts `NoOracle`. Stables count as exactly USD 1.00. With `staleOracleFallback` on (`config/limits.json`), a quote refused only for `OracleStale` is measured again as an unpriced token: the trial sell stays on, the oracle check is off, and the quote names the stale feed and its age. | Unit tests with mock feeds; fork tests against the live feeds; the fallback in `apps/api/test/swap.test.ts` |
| Gaming the trial sell | The trial sell is a real sell of up to 5% of the bought amount, inside the same transaction, through the reversed path; if it fails the whole buy reverts `SellProbeFailed`. See the limits below. | Fixture token "Trap" on a fork and in `evidence/dry-run.md` |
| `to` is a contract | Output is measured at `to` (balance difference), so a token that taxes or redirects the final transfer is caught by `minOut`. A `to` that rejects QIE makes the call revert (`NativeTransferFailed`); funds stay with the caller. | Unit tests `MinOut` and `NativeTransferFailed` (a recipient without `receive`) |
| Rounding | Tax and deviation shortfalls round up (`Math.mulDiv` with `Rounding.Ceil`), so a limit is never passed by rounding. A trial sell that rounds to 0 tokens is refused, not skipped. | Unit tests at the tax and deviation limits; fuzz tests of the `minOut` floor and of nothing left behind |
| Plan payments (`KawalPlans`) | QUSDC goes from the payer straight to the treasury fixed at deployment; the contract holds nothing and has no way to move tokens. Prices, period and treasury are immutable. The treasury must receive exactly the amount, or the call reverts (`ShortTransfer`), which also refuses fee-on-transfer tokens; `maxAmount` caps what a payer can be charged. The paid-until date only grows. | `test/unit/KawalPlans.t.sol` (unit and fuzz), `test/invariant/KawalPlansInvariant.t.sol` (the contract never holds tokens) |
| Fixture tokens bought by outsiders | Both fixture tokens only let KawalRouter, the demo wallet and the deployer receive them; only the deployer can sell into the pool. The lists are set in the constructor and cannot change. | `test/unit/KawalFixtureToken.t.sol`, fork tests |

`KawalAttest` is permissionless: anyone can attest, and readers choose which attester they trust (Kawal's attester
address is published in `config/mainnet.json`). `KawalLens` only reads (`staticcall`) and holds no state.

## Web service

- **No user URL is fetched, except alert webhooks.** A webhook must be `https://` on port 443, without credentials in
  the URL, and its name must not be `localhost` or end in `.local` or `.internal`. Private, loopback, link-local
  (including cloud metadata), shared and documentation ranges are refused for IPv4 and IPv6. The check runs again at
  delivery, and the socket connects to the address that was checked, so a name cannot switch to an inside address
  later (no DNS rebinding). Redirects are not followed. Each delivery is signed with HMAC-SHA256
  (`x-kawal-signature`). Tests: `apps/api/test/watch-ssrf.test.ts`.
- **Limits.** Request bodies are capped from `config/limits.json`; previews, fresh token checks, swap quotes, MCP calls
  and watch subscriptions are rate limited per IP; answers are cached. The client IP is read from
  `cf-connecting-ip` only when the connection comes from a Cloudflare address, so the header cannot be forged to
  dodge the limit.
- **API keys.** A wallet with an active paid plan gets a key (decision 0073): 32 random bytes, shown once. Kawal
  stores only its SHA-256 and compares hashes in constant time. The message signed to get one is a Sign-In with
  Ethereum message whose nonce carries a server HMAC; it is valid at most ten minutes and accepted once. A key
  multiplies the per-IP limits by its plan's `limitsTimes` and stops at the plan's paid-until time; an unknown or
  ended key answers 401. Tests: `apps/api/test/keys.test.ts`.
- **The fork stays inside.** `anvil` processes listen on the container's loopback only; `anvil_*` methods are never
  reachable from outside. Each preview resets the fork. The container runs read-only with a CPU cap.
- **Read-only tools for agents.** The MCP endpoint (`/mcp`) has nine read-only tools that never sign; they go through
  the same validation and limits as the REST routes. Two of them build a transaction (a guarded swap, an approval
  revoke) and return it unsigned for the user's own wallet. Nothing in Kawal signs or sends a transaction for a user.
- **Badges cannot load the fork pool.** `/badge/token/<address>.svg` is fetched on every view of the pages that show
  it, so it only reads the report Kawal already holds and never starts a check; its language comes from `?lang=`
  alone, so a cached badge is the same for every viewer.
- **Third-party text is data.** Token names and symbols read from the chain are shown as escaped text, never as HTML.
- **No secrets** in the image, the logs or the repository. Keys are files outside the repository, read from the
  environment at run time by the deploy scripts; the image build uses a strict `.dockerignore`.
- **Little is stored.** The service keeps no user transactions. Usage counts are per day and per kind (token checks
  also keep the token address); no IPs or request bodies are stored. Watch subscriptions keep only what the alert
  needs (address, delivery target, cursor).

## Deployment scripts

- `script/Deploy.s.sol` refuses to run on another chain (`WrongChain`) or with a deployer balance below what the plan
  needs (`ShortBalance`), reads keys from the environment only, and leaves no approval behind (the fixture pools take
  the whole approval).
- `script/Evidence.s.sol` sends the refused swaps with a fixed gas limit so they are mined and recorded as reverts
  rather than dropped by gas estimation.
- Rehearsed end to end on a local fork with throwaway wallets: `scripts/contracts-dry-run.sh` → `evidence/dry-run.md`.
- Run on QIE mainnet with the project wallets: `scripts/deploy-contracts.sh --mainnet` → `evidence/mainnet.md`;
  token verdicts published from the attester wallet: `scripts/attest-tokens.sh --mainnet` → `evidence/attestations.md`.

## Self-review checklist

| Item | Result |
|---|---|
| No owner, proxy, admin function, `selfdestruct` or fee in `contracts/src` | Pass |
| `evm_version = "shanghai"` (no `MCOPY`/`TLOAD` on QIE mainnet) | Pass (`foundry.toml`) |
| Router holds nothing after any call | Pass (invariant suite, 0 violations) |
| Every external entry point `nonReentrant` | Pass |
| Approvals reset to 0 | Pass (unit, invariant, fork) |
| Line coverage of `contracts/src` | See `docs/MEASURED.md` |
| Refused swaps recorded on chain | Pass on mainnet (`evidence/mainnet.md`, scenarios 2 and 3) and on the fork rehearsal (`evidence/dry-run.md`) |
| Fixtures cannot be bought or held by outsiders | Pass (unit and fork) |
| Webhooks refuse private ranges, `localhost` and redirects; checked again at delivery | Pass (`apps/api/test/watch-ssrf.test.ts`) |
| `anvil_*` methods not reachable from outside | Pass (fork on loopback only; the API sends only its own fixed calls) |
| No secrets in the repository or the image | Pass (secret scan in the commit gate; strict `.dockerignore`) |
| Contracts verified on the explorer | Pass: all six contracts in `config/mainnet.json` `kawal`: router, attest, lens, plans and the two test fixtures (`scripts/verify-contracts.sh`, decision 0026) |

### Findings and fixes

1. **Refused evidence transactions were not mined.** Forge drops a transaction that fails gas estimation, and stops
   broadcasting at the first reverted one. Fix: refused calls carry a fixed gas limit, each evidence scenario is its
   own run, and the rehearsal checks every receipt status (`1`, `0`, `0`, `1 1 0`).
2. **Deploying from an underfunded wallet would leave a half-built set.** Fix: `Deploy.s.sol` checks the balance for the
   whole plan before the first transaction.
3. **Router and fixture wiring existed twice** (fork tests and deploy plan could drift). Fix: one shared
   `script/KawalDeployment.sol` and `script/KawalConfig.sol`, used by the scripts and the fork tests.

## What Kawal does not protect against

- **A token that changes after the check.** The trial sell proves the token could be sold by KawalRouter in that
  transaction. A token can treat KawalRouter differently from other sellers, or change its rules later; Kawal cannot
  see the future.
- **A wrong oracle.** The oracle check trusts the QIE oracle feeds. A wrong or halted feed makes the check wrong or
  makes guarded swaps revert.
- **Price moves within your limits.** A swap that stays inside the caller's `minOut`, tax and deviation limits goes
  through, even if someone moved the price just before it.
- **The preview is a simulation.** A fork preview shows what would happen at the block it ran on; the chain can differ
  when the real transaction is mined.
- **Wallets, keys and phishing.** Kawal never holds user keys and cannot stop a user from signing elsewhere.
- **A swap that does not use the router.** Only swaps sent through KawalRouter are enforced on chain. A swap sent
  straight to QIE Dex is only previewed.
- **Kawal being down.** The SDK fails open after 15 seconds: a wallet that wraps its provider with `kawal-sdk` keeps
  working without a preview when Kawal does not answer. The contracts do not depend on the web service.
