# Plans paid in QUSDC on chain: the plans API and the /plans page

- Status: accepted
- Date: 2026-11-30

## Context

Decisions [0060](0060-planned-prices-in-config.md) and [0063](0063-planned-prices-in-the-description.md) published
planned prices (`config/pricing.json`: Free, Builder 25 QUSDC and Wallet 250 QUSDC a month) and said no payment code
existed. A plan that anyone can pay on QIE mainnet, in QIE's own stable coin and without an account, shows the
business model working. The KawalPlans contract is written alongside this change and is not deployed yet: its
`subscribe(planId, periods, account, maxAmount)` takes the price from the payer and sends it straight to the treasury,
`paidUntil`, `active` and `price` read the state, and each payment logs `Subscribed`.

## Decision

- Config: `kawal.plans` in `config/mainnet.json` is the KawalPlans address, null until it is deployed, and
  `kawal.plansTreasury` is where payments go. `config/pricing.json` gains `token` (the `tokens` key of the coin plans
  are paid in; its symbol must equal `currency`) and `periodDays` (the contract's period, 30). A plan's id on chain is
  its index in `plans`. `config/limits.json` `plans` holds the account read's limit per IP, its cache, and how many
  blocks the page waits for each receipt.
- API: `GET /v1/plans` returns the plans with each price in whole tokens and in base units, the period, the token,
  the treasury and the contract (null until deployed), worded in the request's language from `web.plans.items` in
  `config/i18n`. The English words equal those of `config/pricing.json`, and a test keeps them equal.
  `GET /v1/plans/:owner` takes an address or a `.qie` name, like `/v1/lend`, and reads each paid plan's `paidUntil`,
  `active` and `price` and the account's QUSDC balance with `eth_call` at one block. Until the address is set it
  answers `deployed: false` without reading the chain; when the contract cannot be read it answers 503. Both routes
  are in `/openapi.json` under a new "plans" tag.
- Web: `/plans` lists the plans. Until KawalPlans is deployed it says payments are not open and offers no button.
  Once it is, a connected wallet sees its current plan and balance, and each paid plan has a pay button: the wallet
  approves exactly the price to KawalPlans (never an unlimited approval), the page waits for the receipt, then sends
  `subscribe(planId, 1, account, price)` with the price as the cap, waits again, and shows both transactions and the
  paid-until time from the `Subscribed` event. The button is disabled when the wallet holds too little QUSDC, or when
  the contract asks a price other than the one shown. The footer links the page next to Pitch, and the limits section
  of `/docs` links to it.
- The e2e fixtures `plans-en.json`, `plans-ms.json` and `plans-account.json` are the API's own answers, written by
  its test (`UPDATE_PLANS_FIXTURES=1`) as the OpenAPI fixtures are.

## Consequences

- After KawalPlans is deployed, setting `kawal.plans` opens payments on the page and the API with no code change.
  The tests do not depend on that address: they set it themselves.
- The page says what a payment does during the beta: it is recorded on chain now, while the API key and the higher
  limits that will read it are not built yet.
- A price changed on chain but not in `config/pricing.json`, or the reverse, stops payment on the page until the two
  match. Changing a plan's English words means editing `config/pricing.json` and both language files.
- To close payments again, set `kawal.plans` back to null.
