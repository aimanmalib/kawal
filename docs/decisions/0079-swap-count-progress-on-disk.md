# The guarded-swap count keeps its progress on disk

- Status: accepted
- Date: 2026-12-14

## Context

`/v1/stats` counts guarded swaps from KawalRouter's `GuardedSwap` events, read in `limits.stats.logChunkBlocks` spans
from the router's deploy block. The totals were kept in memory only, so after every restart (each deploy) the API read
every block since the deploy block again. That cold scan took about two to three minutes, and `/v1/stats` timed out
until it finished.

## Decision

- With a data directory, the scan keeps its progress in `swaps.sqlite`: the next block to read, the outside and
  internal swap totals, and a SHA-256 of each distinct outside wallet. It is saved after every span, in one
  transaction, so a restart in the middle of a scan goes on from the last span read.
- No wallet addresses and no transactions are stored. The hashes exist only so distinct wallets can still be counted
  after a restart.
- The saved progress belongs to one router address, deploy block and `kawal.internalWallets` list. When any of them
  changes, it is dropped and the scan starts over from the deploy block. This keeps decision 0078's rule: a wallet
  added to the internal list is never counted as outside use from the old scan.
- Without a data directory, nothing changes: the progress lives in memory for the process.

## Consequences

- After the first start with this change, a restart reads only the blocks since the last scan, and `/v1/stats`
  answers without the cold-scan wait.
- A change to the internal wallet list costs one full scan, as every restart did before.
- Undo: revert this change and delete `swaps.sqlite`; the counts come back the same from the chain.
