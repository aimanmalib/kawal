# The token board shows why each token got its verdict

- Status: accepted
- Date: 2026-11-26

## Context

The `/tokens` board showed a verdict, the time of the last check and the highest tax, but not the reason. A reader
saw "Check before buying" on most rows and had to open each token to learn whether that meant unverified source
code, an empty pool or an owner who can mint. `GET /v1/tokens` did not carry the reasons either, so an API client had
the same gap. Every reason was already in the stored report of each token; only the board left them out.

## Decision

- `GET /v1/tokens` returns each stored report's `reasons` (`code`, `params` and `text` in the caller's language,
  the same shape as `GET /v1/token/{address}`). No new check runs to produce them.
- A top-level `reasonCounts` counts each reason code over the tokens other people listed. Kawal's own test tokens
  are left out, so the counts describe the third-party tokens only.
- One list, `tokenCheck.reasonOrder` in `config/limits.json`, sets the severity order of the reasons. It sorts each
  row's reasons, the keys of `reasonCounts`, and the rows: checked before unchecked, higher verdict first, then the
  most severe reason. Test tokens stay last. Changing the order is a config edit, not a code change.
- The page shows the main reason in a "Why" column (a line under the row on a phone) with "+N more reasons", and a
  summary above the board built from `reasonCounts`. Plural forms are `one`/`other` keys picked with
  `Intl.PluralRules`; Malay has only `other`.
- The report hash is unchanged: the stored report is not reordered, only the copy sent with the board.

## Consequences

- The counts on the page are generated from the same stored reports as the rows, so they cannot drift from them.
- A token can carry several reasons, so the counts add up to more than the number of tokens; the summary says so.
- Rollback: remove `reasons`/`reasonCounts` from the board response and the column; nothing is stored differently.
