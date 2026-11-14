# Security

> **Status: draft.** This is a written self-review made while building Kawal, before the contracts go to mainnet. It is
> not an audit and Kawal does not claim to be audited. The final version replaces this draft before submission.

Kawal has two halves: contracts on QIE mainnet (`contracts/src`) and a web service that previews transactions on a
local fork (`apps/api`). Both are covered below, then the limits.

## Contracts

All contracts: Solidity 0.8.28, `evm_version = "shanghai"`, no owner, no proxy, no admin function, no
`selfdestruct`, no fee. Nothing can be changed after deployment; a bug means a new contract and a config switch that
hides the swap page, never a fix in place.

| Threat | Answer in the code | Checked by |
|---|---|---|
| Re-entrancy and token callbacks | `buy`, `sell` and `swap` are `nonReentrant` (OpenZeppelin `ReentrancyGuard`). A token that calls back during a transfer or a trial sell hits the guard and the whole call reverts. | Hostile token tests `test/unit/KawalRouterHostile.t.sol` |
| Balance or approval left in the router | Every call measures balance differences, sends the whole output to `to`, refunds unused input to `msg.sender`, and sets each approval to Qiedex back to 0 with `forceApprove`. `receive()` only accepts QIE from WQIE and the Qiedex router. | Invariant suite `test/invariant` (no QIE, token or approval left after random buys, sells and swaps, both on success and on revert); `_assertClean` in fork tests |
| Fake path | Path length 2 or 3, no zero address, no repeated hop, first ≠ last, `path[0]` = WQIE for `buy` and last = WQIE for `sell`, and every hop must be an existing pair of the Qiedex factory. | Unit tests of the `BadPath` cases |
| Oracle manipulation and staleness | The fair value uses the QIE oracle feeds (USD), not pool prices. A feed older than `maxOracleAge` reverts `OracleStale`; a non-positive answer or a token without a feed reverts `NoOracle`. Stables count as exactly USD 1.00. | Unit tests with mock feeds; fork tests against the live feeds |
| Gaming the trial sell | The trial sell is a real sell of up to 5% of the bought amount, inside the same transaction, through the reversed path; if it fails the whole buy reverts `SellProbeFailed`. See the limits below. | Fixture token "Trap" on a fork and in `evidence/dry-run.md` |
| `to` is a contract | Output is measured at `to` (balance difference), so a token that taxes or redirects the final transfer is caught by `minOut`. A `to` that rejects QIE makes the call revert (`NativeTransferFailed`); funds stay with the caller. | Unit tests `MinOut` and `NativeTransferFailed` (a recipient without `receive`) |
| Rounding | Tax and deviation shortfalls round up (`Math.mulDiv` with `Rounding.Ceil`), so a limit is never passed by rounding. A trial sell that rounds to 0 tokens is refused, not skipped. | Unit tests at the tax and deviation limits; fuzz tests of the `minOut` floor and of nothing left behind |
| Fixture tokens bought by outsiders | Both fixture tokens only let KawalRouter, the demo wallet and the deployer receive them; only the deployer can sell into the pool. The lists are set in the constructor and cannot change. | `test/unit/KawalFixtureToken.t.sol`, fork tests |

`KawalAttest` is permissionless: anyone can attest, and readers choose which attester they trust (Kawal's attester
address is published in `config/mainnet.json`). `KawalLens` only reads (`staticcall`) and holds no state.

## Web service

- **No user URL is fetched.** The only planned exception is the alert webhook, which will accept HTTPS only and refuse
  private ranges and `localhost` (not built yet; this draft is updated when it is).
- **Limits.** Request bodies are capped from `config/limits.json`; previews and fresh token checks are rate limited per
  IP; answers are cached.
- **The fork stays inside.** `anvil` processes listen on the container's loopback only; `anvil_*` methods are never
  reachable from outside. Each preview resets the fork.
- **No secrets** in the image, the logs or the repository. Keys are files outside the repository, read from the
  environment at run time by the deploy scripts; the image build uses a strict `.dockerignore`.

## Deployment scripts

- `script/Deploy.s.sol` refuses to run on another chain (`WrongChain`) or with a deployer balance below what the plan
  needs (`ShortBalance`), reads keys from the environment only, and leaves no approval behind (the fixture pools take
  the whole approval).
- `script/Evidence.s.sol` sends the refused swaps with a fixed gas limit so they are mined and recorded as reverts
  rather than dropped by gas estimation.
- Rehearsed end to end on a local fork with throwaway wallets: `scripts/contracts-dry-run.sh` → `evidence/dry-run.md`.

## Self-review checklist (draft)

| Item | Result |
|---|---|
| No owner, proxy, admin function, `selfdestruct` or fee in `contracts/src` | Pass |
| `evm_version = "shanghai"` (no `MCOPY`/`TLOAD` on QIE mainnet) | Pass (`foundry.toml`) |
| Router holds nothing after any call | Pass (invariant suite, 0 violations) |
| Every external entry point `nonReentrant` | Pass |
| Approvals reset to 0 | Pass (unit, invariant, fork) |
| Line coverage of `contracts/src` | See `docs/MEASURED.md` |
| Refused swaps recorded on chain | Pass on the fork rehearsal (`evidence/dry-run.md`) |
| Fixtures cannot be bought or held by outsiders | Pass (unit and fork) |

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
