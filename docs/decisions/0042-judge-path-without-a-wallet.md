# A judge's path without a wallet

- Status: accepted
- Date: 2026-11-25

## Context

A judge reviewing Kawal may have no QIE wallet in the browser. Three things stood in the way:

1. The ready-made "An unlimited approval" example on `/judge` and the home page opened `/tx` with the form filled
   in, but the judge still had to press Preview to see an answer.
2. `/swap` asked for a connected wallet before it would quote anything, so the guarded swap (the core of the
   project) could not be seen at all without one.
3. A quote for a token the router refuses showed amounts as a raw integer labelled "base units", because the
   refused measuring run left no token reading to take decimals from.

## Decision

- Links to `/tx` may carry `run=1`. The page then runs the preview once as it opens; the fields stay editable and
  the visitor's own run replaces that answer. The example built in `apps/web/src/lib/examples.ts` carries it.
  Links without `run=1` (and gallery links, which show a saved answer) still wait for the visitor.
- Without a connected wallet, `/swap` offers "See a quote as the demo wallet": a normal `POST /v1/swap/quote` with
  `from` set to the project's demo wallet (`config/gallery.json previewFrom`, the same wallet the submission
  screenshots use). Nothing connects and nothing is signed; the quote shows a read-only note instead of the sign
  button. A second button asks for the refused test token (`config/gallery.json swapRefused`, a key of
  `config/mainnet.json kawal.fixtures`) and fills it into the form, so the refusal can be seen too.
- `POST /v1/swap/quote` now also answers `token: { symbol, decimals }`, read with `symbol()` and `decimals()` on the
  quote's fork. The page takes decimals from a listed token first, then the preview's reading, then this answer.
  Decimals outside 0–36 or a missing answer stay unknown, and the amount is then labelled as the token's smallest
  units with the reason.
- A counted request (`POST /v1/simulate`, `POST /v1/swap/quote`, …) whose body `from` is one of
  `kawal.internalWallets` is not counted in `/v1/stats`. The `/judge` example and the demo quote run as the
  project's own wallets: they show Kawal, they are not someone using it. Without this, every visit to the example
  would have been counted as an outside preview.

## Consequences

- Each visit to the example runs one preview on a fork. The existing per-IP rate limit applies unchanged.
- A visitor who connects a wallet after a demo quote gets their own quote on the next request; the demo quote never
  turns into something signable.
- To undo: drop `run: '1'` from the example link; the demo buttons are a block in `Swap.tsx` and the counter check
  is one function in `apps/api/src/stats/count.ts`.
