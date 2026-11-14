# 0010. KawalRouter: input checks, measurements and rounding

- Status: accepted
- Date: 2026-11-15

## Context

PRD 4.3 A fixes the interface of `KawalRouter` (guarded `buy`, `sell` and `swap` on QIEDEX): the `Guard` and
`Result` structs, the `GuardedSwap` event, the eight named errors and the order of checks for `buy`. It leaves open
how bad input is reported, how `sell` and `swap` measure tax, what "price" means for the oracle check, how measured
values are rounded, and how the constructor holds the token → feed map. The contract is immutable once on mainnet,
so these rules cannot change later (a bug means a new contract plus a config switch, PRD 7 R1).

## Decision

- **Extra errors.** Besides the PRD list, bad input reverts with `ZeroAmount` (no QIE or zero `amountIn`),
  `BadRecipient` (`to` is zero or the router itself), `BadGuard` (`probeBps` > 500, or `maxTaxBps` /
  `maxOracleDevBps` > 10000), `UnexpectedSender` (QIE sent by anyone but WQIE or the DEX router),
  `NativeTransferFailed` (a QIE payout was refused) and, in the constructor, `ZeroAddress` / `LengthMismatch`.
  Named errors keep revert reasons readable in the explorer and in the preview.
- **Path rules.** Length 2 or 3, no zero address, no hop to the same token, first ≠ last, and every hop must have a
  pair in `FACTORY` (otherwise `BadPath`). `buy` needs `path[0] = WQIE`, `sell` needs `path[last] = WQIE`.
  This is the use of the `FACTORY` immutable: an unknown or fake hop is refused before any funds move.
- **Tax measurement.** Every tax is the shortfall of what actually arrived against the DEX quote taken before the
  swap. `buy`: QIE in, tokens received by the router (`buyTaxBps`). `sell`: the quote is for the user's full
  `amountIn`, so the tax taken when pulling tokens from the user and the tax taken on the way into the pool are
  both counted (`sellTaxBps`); `buyTaxBps` is 0. `swap`: the shortfall of the output token is reported as
  `buyTaxBps` (it covers both tokens' transfer taxes). A third tax on the final transfer to `to` is not a "tax"
  figure but shows up in `delivered`, which is what `to` actually gained, and is caught by `minOut`.
- **Trial sell.** Used by `buy` and `swap` only; `sell` ignores `probeBps` and emits 0 for it. The trial amount is
  `received × probeBps / 10000`; zero (too small to prove anything), a failing quote or a failing swap all revert
  `SellProbeFailed`. The expected amount is the DEX quote for the trial taken after the buy. Trial proceeds (QIE
  for `buy`, the input token for `swap`) go to `msg.sender` at the end of the call. Callers set `minOut` for the
  amount left after the trial.
- **Oracle check.** Prices are USD, scaled to 18 decimals: a configured stable is exactly 1.00, otherwise the
  token's feed (`answer` must be > 0, or `NoOracle`). `fair = amountIn × P_in × 10^decOut / (P_out × 10^decIn)`
  computed with `Math.mulDiv`; token decimals are read at call time. The deviation compares the amount the router
  received (before any trial sell) with `fair`. `maxOracleDevBps = 10000` turns the check off, and then neither
  feeds nor decimals are read, so unpriced tokens still trade.
- **Rounding.** Tax and deviation basis points are rounded UP, so a measured value is never understated against
  the caller's limit (a token taking exactly 10% reads 1000, not 999).
- **Feed map and stables.** Solidity cannot make a mapping `immutable`; `feedOf` and `isStable` are storage written
  only in the constructor, with no function that writes them afterwards.
- **Payouts.** The router pays its whole balance of the output token to `to` and any input token left back to
  `msg.sender`, so nothing stays in the contract even if someone sent tokens to it directly. Approvals to the DEX
  router are set with `forceApprove` (USDT-style tokens) and reset to 0 after each use.

## Consequences

- Unit tests run against a small fee-on-transfer-aware constant-product DEX written for the tests
  (`contracts/test/utils/DexMocks.sol`) and hostile tokens (`EvilTokens.sol`: taxed with separate sell tax,
  sell trap, re-entry from a transfer hook, `false` returns, no return values, downward rebase).
  Fork tests on the real QIEDEX come with P2c.
- A token that changes behaviour after the trial sell is not caught; this is a stated limit in `docs/SECURITY.md`.
- Revert: deploy a new router version and point `config/mainnet.json` at it; `/swap` can be switched off by config.
