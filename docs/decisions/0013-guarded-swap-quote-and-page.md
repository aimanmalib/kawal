# 0013 — Guarded swap quote and the /swap page

Date: 2026-11-15. Status: accepted.

## Context

PRD 4.10 asks for `POST /v1/swap/quote`: simulate the KawalRouter call itself and answer a preview plus a
ready-to-sign transaction, with limits derived from what was measured. PRD 4.11 asks for a `/swap` page (beta,
size limit from config, oracle acknowledgement, rule R16). The router is not on mainnet yet.

## Decision

- **Buys only (QIE → token) in this slice.** Both swaps in the demo script are buys, and a buy needs no token
  approval, so the quote is one fork job with no extra signed step. `sell` and `swap` (token input) need an
  approval transaction first; they are left for a later slice if time allows (PRD 3.3 cut order).
  Path is always `[WQIE, token]`.
- **Measure, then preview, on the same fork.** The quote first `eth_call`s `buy` with permissive limits (minOut 0,
  max tax 10000, oracle check at 9999 when the token is priced so the router reports the deviation, default probe)
  and a state override that funds `from` for that call only. The returned `Result` gives delivered, buy/sell tax and
  oracle deviation. Limits follow PRD 4.10 (`apps/api/src/swap/guard.ts`); every number is in `limits.json` `swap`.
  Then the exact call with those limits is previewed with the engine of decision 0004 on the same block, with the
  sender's real balance.
- **Priced = what the router says.** `feedOf(token)` / `isStable(token)` are read from the router, so the probe
  default (0 for priced tokens, 100 bps otherwise) cannot disagree with the contract. Attestation-based "verdict 1
  in 24 h" is not used until KawalAttest is on mainnet.
- **A refused measuring run is an answer.** The router error is decoded (`SellProbeFailed`, `TaxTooHigh`, …) and
  returned as `refusal`; the limits fall back to the QIEDEX quote and a zero-tax allowance, so the call the user can
  still sign is refused on chain for the same reason (the demo needs that path).
- **Fixed gas on the returned transaction** (`swap.gasLimit`, 800k as in decision 0012), so a wallet can send a call
  that will revert instead of refusing at estimation.
- **Closed unless configured.** `/v1/swap/*` answers 404 `swap_unavailable` while `mainnet.json` `kawal.router` is
  null or `limits.json` `swap.enabled` is false; the header link and the page follow `GET /v1/swap/config`. This is
  also the PRD 7 R1 switch.
- **R16 in the browser.** Before sending, the page asks the wallet for the block number; more than
  `rules.R16.maxBlocksBehind` blocks after the quote's block, the user must refresh the quote.
- **Preview against actual** reads `delivered` from the router's `GuardedSwap` log in the receipt (the router's only
  event: 4 topics, fixed data layout), so the web app needs no ABI library.
- **Loopback RPC allowed in config.** `mainnet.json` `rpc` accepts `https://…` or `http://127.0.0.1:…` so
  `scripts/swap-fork-e2e.sh` can point the API at a local fork that has the router. Other plain-http URLs are still
  rejected.

## Evidence

`scripts/swap-fork-e2e.sh` deploys with `Deploy.s.sol` on a local fork, runs the real API against it and sends each
quoted transaction unchanged → `evidence/swap-fork.md`. Browser flow (acknowledgement, stale quote, outcome,
refused buy, size limit) in `e2e/swap.spec.ts` with a fake wallet and recorded answers.

## Rollback

Set `swap.enabled` to false in `limits.json` (or leave `kawal.router` null): the routes and the page close.
