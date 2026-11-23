# 0034 — Demo video source in the repository

- Status: accepted
- Date: 2026-11-23

## Context

The first demo video was made with a one-off stage page that is not in the repository, so nobody could rebuild it or
check how it was made. The submission package now expects the video to come from a shared video engine (Hyperframes
compositions with the author's cloned voice) with a record of the build next to the source.

## Decision

- `video/` holds the source the engine reads: `skrip.json` (the nine narration lines, the same text as
  `docs/hantar/NARATOR.md`), `filem.json` (length, start second of each line, scene windows, moments the picture follows,
  on-screen text), `index.tmpl` (the scenes), `garis.json` (the voice) and `assets/` (real screenshots of the live app,
  the app's two fonts and the mark). `index.html` is generated from these.
- The narration audio is the existing speech for the same text, kept in `video/work/suara/` with the hash the voice tool
  checks. Rebuilding with unchanged text makes no new speech.
- The scenes are a port of the first video, not a new storyboard: each frame is a pure function of time, driven by one
  paused GSAP tween, so a render is the same frame by frame.
- Colours and fonts are the app's own design tokens (`apps/web/src/styles/tokens.css`), set in `index.tmpl` after the
  engine's default theme, because Kawal has no slide deck theme for the engine to use.
- Build output (`video/out/`, `video/demo.mp4`, `video/.hyperframes/`) is not tracked. The tracked video stays
  `docs/hantar/video/kawal-demo.mp4`.

## Consequences

- A later edit of the video is an edit of `video/` and a new engine build, not a new tool.
- Screen boxes in `index.tmpl` come from `scripts/capture-video.ts`; new screenshots need the boxes copied again.
- Undo: revert the commit; the first video file is unchanged until a rebuilt file replaces it.
