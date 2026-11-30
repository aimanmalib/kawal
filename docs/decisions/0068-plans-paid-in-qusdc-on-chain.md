# Paid plans are bought in QUSDC on chain through KawalPlans

- Status: accepted
- Date: 2026-11-30

## Context

Decision [0060](0060-planned-prices-in-config.md) published planned prices for the paid API in
`config/pricing.json` (Builder 25 and Wallet 250 QUSDC a month) with no payment code. A price with no way to pay it
stays a plan on paper. A competitor in the same track takes payment on chain: a `subscribe` call sends QUSDC straight
to a treasury, the contract holds nothing, and its events unlock the plan. Kawal's own contracts already follow the
same rules: no owner, no admin, no proxy, nothing held.

## Decision

- `contracts/src/KawalPlans.sol` takes payment for the paid plans in QUSDC.
  `subscribe(planId, periods, account, maxAmount)` charges `price(planId) × periods` (1 to 12 periods) to the
  caller with one `transferFrom` straight to the treasury, and checks that the treasury gained exactly that amount
  (`ShortTransfer` otherwise, which refuses fee-on-transfer and rebasing tokens). It refuses an amount above
  `maxAmount` (`AboveMax`), the free plan (`FreePlan`), an unknown plan (`UnknownPlan`), a period count out of range
  (`BadPeriods`) and the zero account (`ZeroAccount`).
- Paid time is kept per account and plan: `paidUntil(account, planId)` moves to
  `max(now, current end) + periods × 30 days`, so paying early extends a running plan from its end and a lapsed plan
  starts again from now. `active(account, planId)` is true until that second. The caller may pay for another
  account, as a gift.
- Every payment emits `Subscribed(account, payer, planId, periods, amount, paidUntil)` with account, payer and plan
  indexed. The log is written before the token calls; a payment that fails reverts it with everything else.
- Plan ids are the order of `config/pricing.json`: 0 free (price 0, cannot be bought), 1 Builder, 2 Wallet. Prices
  are in QUSDC units (6 decimals): 25 becomes 25 000 000.
- The token, treasury, period and prices are constructor arguments and nothing changes them: no owner, no admin, no
  proxy, no setter, no fee of its own.
- `contracts/script/DeployPlans.s.sol` reads the token (`tokens.qusdc`) and the treasury (`kawal.plansTreasury`)
  from `config/mainnet.json` and the prices from `config/pricing.json`. It refuses another chain, and a pricing file
  that is no longer in QUSDC per month. Like the other deployment scripts it sends nothing unless run with
  `--broadcast`.
- The SDK registry carries `kawalPlansAbi`. The address joins `addresses.kawal` once the contract is deployed and
  `config/mainnet.json` names it.

## Consequences

- Unit, fuzz and invariant tests cover the rules with a 6-decimal stand-in for QUSDC and the repo's hostile tokens
  (fee on transfer, downward rebase, re-entry from a transfer hook, `false` returns, no return values). The invariant
  checks that the contract's token balance stays 0 and that the treasury holds exactly the sum of the logged amounts.
- A new price, period or treasury needs a new deployment; paid-until times on an old one stay readable there.
- The treasury cannot record a plan by paying itself (its balance does not rise), and tokens sent to the contract
  outside `subscribe` cannot be recovered, since there is no admin to move them.
- Nothing is charged until the contract is deployed and the app offers it; Kawal stays free in the beta.
- Taking it back: stop offering the plans in the app; the contract holds nothing and needs no shutdown.
