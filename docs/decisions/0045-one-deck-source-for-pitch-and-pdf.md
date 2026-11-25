# One deck source for /pitch and the PDF

- Status: accepted
- Date: 2026-11-25

## Context

The deck existed twice. `/pitch` built eight slides from `config/judge.json` and i18n keys, with live numbers
from `/v1/stats`, and `scripts/render-pitch.ts` printed that page to `docs/hantar/kawal-pitch.pdf`. The PDF
dated from 17 Nov: it showed the old interface, a numbers slide of zeros without the project's own use beside it,
and no slide named after the judging criteria (Innovation, Technical Quality, User Experience, Mainnet
Integration, Business Potential). The submission checks used for this event also expect the deck to come from a
deck engine that refuses a number it cannot find in a named source file, text it cannot fit, and any network
request while printing.

## Decision

- `deck/kandungan.json` is the one source of the deck: eleven slides, each criterion slide titled with the
  criterion's own words. Its field names (`tajuk`, `slaid`, `poin`, `angka`, `kaki`) are the deck engine's
  schema. The engine prints it to `docs/deck.pdf` and records what it did in `deck/JANA.json` (source hash, PDF
  hash, number sources, theme); `deck/index.html` and `deck/meta.json` are its other outputs. Every number on a
  slide must appear in `docs/MEASURED.md`, `README.md`, `docs/hantar/PRESENTATION.md` or `config/mainnet.json`.
- The slide colours and type come from the site: `apps/web/src/styles/tokens.css` plus `deck/fonts.css`, which
  points the engine at the web app's pinned Hanken Grotesk and JetBrains Mono files so they are embedded.
- `deck/kandungan.ms.json` is the Malay copy, slide for slide. `/pitch` renders whichever file matches the page
  language, so the page and the PDF say the same thing. The PDF is English only; the page links it.
- The team slide carries the one AI disclosure ([0041](0041-one-ai-disclosure-and-who-built-this.md)) word for
  word in each language, split into three points; `/pitch` no longer renders the `WhoBuilt` box (`/judge` still
  does).
- "Use so far" is no longer live on `/pitch`. It states the measured outside use (zero), the project's own use
  that is not counted, and the 90-day targets, all from `docs/MEASURED.md`; the live counts stay on `/stats`.
- Screenshots are the live site's: `scripts/render-gallery.ts` was run again (`docs/hantar/img/`), and the phone
  shot is from the user guide (`docs/guide/`). The build bundles them through `apps/web/src/lib/deck.ts`.
- `config/judge.json slides`, the `web.pitch.*` slide keys and `scripts/render-pitch.ts` are removed, and
  `docs/hantar/kawal-pitch.pdf` is replaced by `docs/deck.pdf`.

## Checks

- `apps/web/test/deck.test.ts`: English and Malay have the same slides, kinds, screenshots and numbers; the team
  slide equals `web.common.aiDisclosure`; the SHA-256 of `deck/kandungan.json` and `docs/deck.pdf` match
  `deck/JANA.json`, so an edit to the source without printing again fails the gate.
- `e2e/pitch.spec.ts`: every slide title in order, the disclosure, screenshots loaded, the PDF link serves a PDF,
  no side scroll at 320 px, and no slide content past its frame at 1440 px, in both languages and both engines.

## Consequences

- Changing a slide means editing `deck/kandungan.json` and `deck/kandungan.ms.json`, then printing the deck
  again; the test above names the step when it is skipped.
- The figures on the deck are those of `docs/MEASURED.md` on the day it was printed; when the measurements are
  run again before submission, the deck is printed again from the same source.
- Undo: restore `config/judge.json slides`, the old `Pitch.tsx` and `scripts/render-pitch.ts` from the commit
  before this one.
