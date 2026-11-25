# Demo video v2: the result on screen at second 8, under 90 seconds

- Status: accepted
- Date: 2026-11-26

## Context

The first video (ADR 0023, swap scene redone in ADR 0030) ran 153 s. A review measured nine pauses of 1.5 s or more,
46.5 s in all, the first product screen at about 0:19 and its result at about 0:27. The token board in it mostly said
"Not checked yet", and no scene showed a transaction on the explorer. The video is made only through the shared video
engine (`video/` holds its sources; `video/JANA.json` records the build), so the fix is a new script and new scenes,
not an edit of the MP4.

## Decision

- Ten narration lines, each starting 0.5 s after the previous line's audio ends, so there is no long pause. The voice is
  the author's cloned voice, as before, and the end card and a name card say so.
- The preview of the unlimited approval is already on screen when the `/tx` scene opens at 7.85 s, while the first line
  ("…the method does not exist") is still ending.
- New scenes: a name card (no recorded clip of the author exists, so a card stands in), one of the swaps sent exactly as
  quoted on the QIE explorer, the refused buy of the test token on the explorer, the token board with names and verdicts
  and one report with its on-chain attestation, three measured numbers, and the home page "Use so far" table, which shows
  zero use from outside the project.
- The approvals, watch and lending scenes are left out to keep the video under 90 s; they are on the site and in the guide.
- Explorer screenshots are cut at the left edge of the page content, so the explorer's side bar and logo are not shown.
- Every number said or shown comes from `docs/MEASURED.md` at build time: 3 contracts with verified source, 35 calls to
  KawalRouter with 2 refused, more than 470 tests (472 measured), 0 outside use, 20 swaps that delivered the previewed
  amount (the one shown: 0.006131 QUSDC previewed and delivered).
- No music. The engine mixes narration only; a track made outside it would fail the engine check, and a licensed track
  needs its licence checked and credited. With pauses removed the video has no dead air without music.

## Consequences

- `scripts/capture-video.ts` now also captures the two explorer pages, the board, a token report with its attestation and
  the "Use so far" table, and no longer captures `/approvals`, `/watch`, `/lend` or `/stats`.
- When a number in `docs/MEASURED.md` changes (tests before the final submission check), the line in `video/skrip.json`,
  `video/filem.json` and `docs/hantar/NARATOR.md` must change with it and the engine must be run again.
- Undo: the 153 s video is in git history (`docs/hantar/video/kawal-demo.mp4` before this change).
