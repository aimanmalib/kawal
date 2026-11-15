# 0016 — QIELend health page and the A3 watch alert

Date: 2026-11-15. Status: accepted.

## Context

PRD 4.9 asks for `GET /v1/lend/<address>` and `/lend/<address>`: supplies, borrows, health factor, the QIE price that
triggers liquidation when WQIE is collateral, and a "if the price moves X%" slider computed in the browser, using
`getAssetsIn`, `getAccountSnapshot` per market, `markets(cToken)`, `oracle().getUnderlyingPrice` and
`getAccountLiquidity`. PRD 4.8 A3 alerts a watched address whose QIELend health is under 1.25 or that has a shortfall.
ADR 0015 moved A3 and A4 to this slice. The P3c row (A3 + A4 + QIELend + `/status` + `/stats`) is larger than one
session, so it is split: this slice is QIELend + A3; A4, `/status` and `/stats` are the next slice.

## Decision

- **Reads** (`apps/api/src/lend/reader.ts`) at one block: `getAssetsIn`, the comptroller's `oracle()`, then for every
  market in `config/mainnet.json lend.markets` `getAccountSnapshot`, `markets(cToken)` (Compound v2 returns
  `(isListed, collateralFactorMantissa, isComped)`; the spike and a mainnet call confirmed three words) and
  `getUnderlyingPrice`, then `getAccountLiquidity`. A non-zero Compound error code or a revert in a market = the read
  fails and the route answers 503, rather than a health number built on a missing market.
- **Maths** (`lend/health.ts`, pure). USD values use QIELend's own price oracle (scaled `1e(36 − decimals)`), the
  prices the comptroller liquidates with, not the QIE Oracle feeds. Supplied = cToken balance × exchange rate.
  Collateral = supplied × collateral factor in entered markets only. Health = collateral ÷ borrowed (null without a
  borrow). On the recorded borrower, collateral − borrowed equals the comptroller's `getAccountLiquidity` to the cent,
  which is the test that the maths matches the contract.
- **Liquidation price and slider.** Markets whose underlying is `lend.qieToken` (WQIE) move with QIE; the rest stay.
  The answer carries four sums (`scenario`: collateral and borrow, QIE-priced and other). Health at a QIE multiplier
  k is `(cOther + k·cQie) ÷ (bOther + k·bQie)`; the liquidation price solves it for 1. It can be a fall (WQIE
  collateral) or a rise (WQIE borrowed against stable collateral); none when QIE alone cannot cause it. The slider
  range comes from `limits.json lend.slider*` through the API answer.
- **Route** `GET /v1/lend/:owner`: address or `name.qie` (the name is read with the PRD 4.2 resolve function, for
  display), CORS open, `lend.perMinutePerIp`, per-account cache `lend.cacheSeconds`. The `:owner` parsing that
  `/v1/approvals` had is now one helper (`routes/owner.ts`) used by both; the search box is one component.
- **A3** runs in `Watcher.market()` (every `marketPollMs`, 5 min) after A5/A6. Each watched address costs one
  `getAssetsIn` call when it is in no market (no borrow is possible without entering one); otherwise the full read.
  At most `watch.lendAccountsPerCheck` addresses per check, rotating. Fires when health < `watch.lendHealthMin` or
  the comptroller reports a shortfall (level `danger` under 1 or with a shortfall, else `caution`), once per
  condition, again only after it clears, like A5/A6. An unreadable address keeps its previous state.
- **Page `/lend`** (nav "Lending" / "Pinjaman"): summary (health, supplied, borrowed, borrow limit), the liquidation
  sentence, a card per market with a position, the slider with `aria-live` output. Read only; no lending transaction.

## Evidence

- Offline: `apps/api/test/lend.test.ts` replays a real borrower recorded at block 11913755
  (`test/fixtures/lend-live.json`, recorder `test/record-lend.ts`): health 2.27, liquidation at QIE 0.0679 USD,
  collateral − borrowed = comptroller liquidity. Also the maths on hand-built positions (fall, rise, none, partial),
  the route (name, 400, 404, 503, 429) and A3 edges, including through `Watcher.market()`.
- Browser: `e2e/lend.spec.ts` (WebKit iPhone 13 + Chromium, 320 px): the slider at −60% shows health 0.91 and
  "liquidation possible". It also caught the nav row not re-centring after a language switch; fixed in `Layout`.

## Undo

Drop `lend` from `server.ts` deps (route 404) and the `lendCheck` call from `Watcher.market()` (no A3). Config keys
can stay.
