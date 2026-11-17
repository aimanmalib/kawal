# 0028 — Measuring the preview against real swaps on mainnet

Date: 2026-11-17. Status: accepted.

## Context

The plan's measurement table asks for 20 real swaps by the project on mainnet, with the difference between what the
preview said would arrive and what arrived, and no case where the preview said a swap would go through and the chain
refused it. `docs/MEASURED.md` also promised the gas of a guarded swap with and without the trial sale. The numbers
must come from the path a user takes, not from a script that recomputes its own expectation, and every transaction
must be the project's own (PRD K16, K17).

## Decision

- `scripts/swap-mainnet.sh --mainnet` sends the swaps from the demo wallet. For each one it asks the live site for a
  quote (`POST /v1/swap/quote`, internal header so it is not counted in `/stats`), then sends the call the quote
  returns with the demo key from the environment (`contracts/script/Swap.s.sol`). What arrived is read from the
  router's `GuardedSwap` event in the receipt. The preview is the quote's own fork run of the same call
  (`measured.delivered`, `preview.gasUsed`).
- Settings live in `config/measure.json` `swaps`: 20 swaps of 0.04 QIE to QUSDC sent exactly as quoted, then 6 of the
  same buy with a trial sale of 100 bps. QUSDC is priced, so the app turns the trial sale off for it; `Swap.s.sol`
  switches it on and lowers the floor by the same share, which is the only change to the quoted call. Those rows
  measure gas only: the part sold back does not reach the buyer, so they deliver less than the preview by design.
- `Swap.s.sol` refuses another chain, a call that is not `buy`, and a quote whose recipient is not the demo wallet.
  Calls are sent with the quote's gas limit and without forge's simulation, so a refused swap is still mined and
  counted. A marker file per swap stops a resumed run from sending the same swap twice.
- `scripts/measure-swaps.ts` reads `evidence/swaps.md` (written by the sending script, never by hand) and writes the
  section of `docs/MEASURED.md`. The run was rehearsed on a local fork of mainnet first.
- Gas is reported twice: billed (receipt `gasUsed`) and executed (`debug_traceTransaction` with the call tracer). On
  QIE a call that uses less than about half of its gas limit is billed about half of the limit, so with the fixed limit
  of `swap.gasLimit` in `config/limits.json` every receipt shows the same number and says nothing about the trial sale.

## Consequences

About 1.04 QIE of the demo wallet becomes QUSDC that stays in that wallet. The swaps are small and back to back, so
they show the preview matching the chain when nobody else trades in between; a larger or slower swap can deliver
less, which is what the slippage floor in every quote is for.

Because of the billing floor, the fixed gas limit in the quote makes a user pay for about twice the gas a plain guarded
swap runs. Setting the limit from the quote's own measured gas plus a margin would lower that; it is a config and
quote change left for later, recorded in the README limitations.
