# The owner's second wallet is internal

- Status: accepted
- Date: 2026-12-13

## Context

Decision 0036 made the owner's wallet internal, so the usage counts on `/stats`, the home page and
`scripts/check-claims.mjs` never mistake the owner's own swaps for outside use. Since then the owner has set up a
second wallet, `0x0972De2881129a1e4CC1DeF952ce7c5fDa4ED4B7`, which the deployer funded on mainnet. It was not in
`kawal.internalWallets`, so a guarded swap sent from it would have been counted as a swap from a wallet outside the
project.

## Decision

`config/mainnet.json` `kawal.internalWallets` gains `0x0972De2881129a1e4CC1DeF952ce7c5fDa4ED4B7`. It is added before
any swap is sent from it through Kawal. Nothing else changes: the counters read the list from the config, and
`/stats` lists every wallet in it under what is not counted.

## Consequences

- `/v1/stats` `excludes.internalWallets` and the home page's count of the project's own wallets grow by one.
- Past counts do not change: no guarded swap has been sent from this wallet.
- Undo: remove the address from the list and deploy. Any wallet the owner uses later is added the same way, before
  its first swap.
