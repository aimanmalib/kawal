# A phone menu, one mark everywhere, and section tags that name an interface

- Status: accepted
- Date: 2026-11-26

## Context

An outside review of the home page scored its look below the strongest entries on three points. On a phone the
header's place links ran off the right edge ("W…"): the row scrolled sideways inside itself and nothing showed that
more links existed. The brand was a generic shield icon, used in the header only. The headline topped out at 56 px on
a wide screen, and the home page sections had no small label that told a reader what each one was about.

## Decision

- Below 66rem (1056 px) the header holds the mark, the language switch and a Menu button. The button opens a solid sheet under
  the header with every place, the judge and developer links and the wallet button. It closes on Escape (focus goes
  back to the button) and on any new page. While it is open, `html` gets `overflow: hidden` (WebKit ignores the lock
  on `body`). The header has no `backdrop-filter` and nothing in it is animated. From 66rem the same elements join one
  header row (mark, places, language, wallet); from 66rem the header row is wide enough (it takes the wide header measure there) for all six places in Malay; below that it is capped at the reading measure.
- Kawal's mark is a lime tile with a tick over a rule: "checked, at this block". It is drawn once (`Mark.tsx`) and used
  in the header, the frame of the saved answer on the home page, the footer, and the favicon, from which the OG card
  and the logo are rendered.
- The home headline has its own size step (`--step-hero`, up to 76 px). Each home section heading carries a small
  mono tag in the accent colour that names the interface the section is about (`eth_simulateV1`, `POST /v1/simulate`,
  `KawalRouter.buy`, `GET /v1/stats`, …). It is sentence case, not a decorative number, and the text lives in
  `config/i18n` under `web.home.<section>.tag`.
- The pitch deck shows product pictures cropped close to the answer (`scripts/render-deck-shots.ts`, sizes in
  `config/gallery.json deckShots`), so they read large in the share of the slide the deck engine gives a picture.

## Consequences

- Tests that clicked a place link on a phone open the menu first; `e2e/menu.spec.ts` covers the sheet at 320, 390 and 960
  px and the single row at 1056 and 1440 px in both languages.
- Going back: the header row and the shield icon are in git history; the tags are one key per section.
