# 0038 — Home page first screen and story order

- Status: accepted
- Date: 2026-11-25

## Context

An outside review on 25 Nov 2026 scored the look of the home page 25 of 45 against the strongest entries. The first
screen was a heading and an empty input: no answer, no proof, no media, and the page ended after one screen on a
phone. The leading entries open with their product's real output on mainnet and then tell their story in order.
Decision [0035](0035-home-page-story-and-gallery.md) already added "Who it is for" and a gallery of real transactions.

## Decision

- **A real answer in the first screen.** Next to the input (below it on a phone) a browser frame shows one saved
  preview: an unlimited approval of QUSDC from the project's demo wallet to a placeholder address with no code. The
  live API raises two danger warnings for it. `scripts/render-home-preview.ts` asks the live site once per language,
  with the internal header so the requests are not counted, refuses to write unless the call goes through with two
  danger warnings, and saves `apps/web/public/home-preview.json`. Visitors read that file; no fork runs for them. A
  link fills the preview form with the same call so it can be run again on today's chain. The input stays.
- **Story order.** The problem (the answer QIE's RPC gives to `eth_simulateV1`, quoted from the `measure-gap` table
  of `docs/MEASURED.md`) → the product (demo video and the three examples) → proof on mainnet (the two buys
  KawalRouter refused, linked to the explorer, the router call count quoted from `measure-mainnet`, one sentence on
  the QIE Oracle price check, a screenshot of the refusal) → the gallery of [0035](0035-home-page-story-and-gallery.md)
  → how it works → who it is for → use so far (a link to `/stats` until the usage section is built) → questions →
  who builds it and its limits.
- **Media.** The demo video is embedded with `preload="none"`, no autoplay, and a poster cut from the video itself; a
  crop of the `/swap` refusal screenshot sits under the proof. Both are WebP files under `apps/web/public/shots/`,
  with their pixel size in `config/gallery.json` `homeMedia` and alt text in both languages. The app has one dark
  theme, so there is no light screenshot to show.
- **Layout.** Phones keep one column. From 66rem the home page takes the header's width: the answer frame sits
  beside the input, and each later section puts its heading in a left column with the content in a reading measure.
  No eyebrow labels, no decorative numbers, no uniform card grid, no gradients, no blur. "How it works" is a real
  sequence, drawn as a line through points; the order is the list's.
- **One source for each fact.** `measured.ts` now also reads the first table of a MEASURED section, so the RPC answer
  is quoted from the same line the measuring script wrote. The two refused hashes live in `config/gallery.json`
  `homeProof`; the browser test checks that each is in `docs/MEASURED.md`.

## Consequences

- The saved preview ages: its date and block are shown next to it. Render it again with
  `node scripts/render-home-preview.ts` before a submission deadline.
- When the usage section is built, it replaces the `/stats` link in "Use so far".
- Reverting is removing the new components from `Home.tsx`; the saved file and the media are not read anywhere else.
