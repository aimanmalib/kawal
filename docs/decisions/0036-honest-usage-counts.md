# 0036 — Usage counts that leave out known own and review traffic

- Status: accepted
- Date: 2026-11-24

## Context

`/v1/stats` counts public requests that do not carry the internal header and do not come from a private address.
Before every scripted call to the live site sent that header, the project's own test runs on 15–17 Nov 2026 were
counted as previews and SDK downloads, and an outside review session on 22 Nov 2026 was counted as previews, token
checks, an approval list, a transaction lookup and an SDK download. Read on 23 Nov 2026, every counted request was
one of those, so the honest number of outside requests was zero while the page showed 65 previews.

Separately, the owner's own wallet had not been listed with the project wallets, so a swap from it would have been
counted as outside use.

## Decision

1. **The owner's wallet is internal.** `config/mainnet.json` `kawal.internalWallets` gains
   `0x010dF467d3E8847953144825544eFC41863b798f`. Swaps from it are counted with the project's own swaps.
2. **Known rows are listed, not deleted.** `config/limits.json` `stats.excluded[]` holds `{day, kind, n, reason}`
   entries: `n` requests of counter `kind` on UTC `day`, with `reason` `ownTests` or `review` (text in both
   languages under `web.stats.reasons`). The usage database is never edited.
3. **The answer subtracts them.** `apps/api/src/stats/exclude.ts` takes each entry off its row, never below zero,
   recomputes totals, the per-day list and the first counted day, and drops tokens first checked on a day whose
   token checks were all left out. The answer gains `excluded[]` with what was actually taken out, and `/stats`
   shows it under "Not counted".
4. **Every call from the project to the live site carries `x-kawal-internal: 1`**, including the deploy health
   check and the uptime check, which read routes that are not counted anyway.
5. Rows after 22 Nov 2026 are added only when the server log (time and route, no addresses) matches a project or
   review session. Read on 24 Nov 2026, there were no counted rows after 22 Nov, so none were added.

## Consequences

- The counters now show only outside use; on 24 Nov 2026 that is zero, and the page says so.
- A test replays the 23 Nov reading against the configured list and expects nothing left; removing any one entry
  turns it red.
- Rolling back is removing entries from `stats.excluded`; the raw counts return unchanged.
