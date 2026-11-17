# 0029 — Swap gas limit from the preview

- Status: accepted
- Date: 2026-11-17

## Context

`POST /v1/swap/quote` returned every guarded swap with the fixed gas limit `swap.gasLimit` (800000) from
`config/limits.json`. The 20 swaps measured on mainnet ([0028](0028-measured-swaps-on-mainnet.md)) ran about 204000
gas each, but QIE billed 401150 for every one: when a call uses less than about half of its gas limit, the chain bills
about half of the limit. A user signing the quoted call therefore paid for about twice the gas the swap ran.

## Decision

- The quote still previews the call with `swap.gasLimit`, so a swap that needs more than the measured figure is not
  refused by the preview for lack of gas.
- The call the user signs carries the preview's gas plus `swap.gasMarginBps` (5000, that is 50%), rounded up and never
  above `swap.gasLimit`. A preview that did not go through, or has no gas figure, keeps `swap.gasLimit`.
- The margin covers gas refunds already taken off the preview's figure (at most a fifth of it), the share of gas a
  call keeps back from the calls it makes, and small changes in state between the quote and the swap. The config
  schema keeps the margin under 100%, so the signed limit stays under twice the gas the swap runs and QIE's billing
  floor (half the limit) stays under what the swap uses.
- `scripts/swap-fork-e2e.sh` now records the signed limit and the gas used for each swap in `evidence/swap-fork.md`,
  and fails when a swap the quote expects to go through is signed with less gas than the preview used.

## Consequences

On a local fork of mainnet the QUSDC buy was signed with 298952 and used 199301, against 800000 before; the refused
fixture buys keep 800000 because their preview did not go through. A swap whose gas grows by more than the margin
between quote and signing (for example a token that starts a large internal sale on that transfer) runs out of gas
and is refused by the chain; nothing is lost but the gas, and a new quote measures again. The mainnet figures in
`docs/MEASURED.md` stay those of the 20 swaps sent with the fixed limit; a later measuring run would show the new
billing. Rollback: set `swap.gasMarginBps` high enough that the signed limit reaches `swap.gasLimit` (the schema allows
9999), or revert this change.

Measured on mainnet (2026-11-17): 5 swaps sent with the new quotes signed a median limit of 273266 and were billed
182177 gas each, against 401150 for the 20 swaps sent with the fixed limit. Figures and transactions:
[`docs/MEASURED.md`](../MEASURED.md#guarded-swaps-on-mainnet) and `evidence/swaps.md`.
