# 0023 — Demo video version 1

Date: 2026-11-16. Status: accepted.

## Context

PRD 8.4 asks for a demo video of 150 to 170 s (hard limit 175 s), 1920×1080, English narration and burned-in
subtitles, made only of real product screens, with a copy at `/demo.mp4`. Version 1 is due at gate G4, before the
deployer wallet is funded, so the swap scene cannot yet show a refused purchase on mainnet. The submission check also
refuses a video whose first 15 s are black or frozen for more than a few seconds, and the dark terminal of the opening
counted as both.

## Decision

- The video is rendered from an HTML stage, one frame at a time, from screenshots taken by `scripts/capture-video.ts`
  and from real RPC and MCP answers. Screen recording was not used: it drops frames on a busy host.
- Narration is a synthetic voice, said so in the README, `docs/hantar/POLISI-AI.md` and the YouTube description.
- The swap scene shows `/swap` as it is today, with the note that swaps open once the router is live; nothing claims
  the router is deployed. The scene is recorded again after the contracts are on mainnet.
- The opening terminal sits on a lighter surface than the page and moves slowly (a push in and a scroll), so the
  first 15 s are neither black nor frozen by the check's own thresholds.
- `/demo.mp4` is served from the image like the other static files, with single byte ranges (206 and 416), because
  Safari will not play a video from a server without them. One 15 MB file viewed by judges is small next to the
  traffic limits; the YouTube upload stays the main link.
- The file itself lives at `/demo-<first 12 hex digits of its SHA-256>.mp4`, cached for a year like the hashed
  web assets, and `/demo.mp4` answers `302` with `cache-control: no-store` to that name (`web.versionedFiles` in
  `config/limits.json`). Measured on 16 Nov 2026: the CDN kept a copy of `/demo.mp4` taken before byte ranges
  reached it and answered `Range` requests on that copy with `200` and the whole file for up to a day, so Safari
  could not play it. Fresh CDN copies do answer `206` (measured with a new query string: MISS then HIT, both `206`).
  With the hash in the name, a new recording gets a new URL and no CDN copy of an older file is ever served for it;
  the plain name is never stored by the CDN.

## Consequences

- `docs/hantar/video/` holds the MP4 and the subtitles; the image copies the MP4, so `.dockerignore` lists it.
- A second recording is needed after the router is deployed (the swap scene, and the numbers of the closing scene).
