# 0030 — Demo video swap scene recorded on mainnet

- Status: accepted
- Date: 2026-11-17

## Context

Version 1 of the demo video ([0023](0023-demo-video-v1.md)) was recorded before the router was on QIE mainnet, so its
swap scene showed `/swap` with the note that swaps open later, and the narration said the same. The router, the trap
test token and 20 measured swaps are now live ([0026](0026-mainnet-deployment.md), [0028](0028-measured-swaps-on-mainnet.md)).

## Decision

- Record the swap scene again from the live page: a quote for a listed token (amount out and the limits the router
  enforces), then a quote for the trap test token, which the page refuses because its trial sale fails.
- Both quotes are asked as the demo wallet through a read-only stand-in wallet that answers only the address and chain
  id and refuses every other request, so recording never signs or sends anything. The stand-in and the quote steps live
  in `scripts/lib/swap-capture.ts`, shared by `scripts/render-gallery.ts` and `scripts/capture-video.ts`.
- The new narration line keeps the scene inside its 18 seconds and only states measured facts: the router is live, a
  token that cannot be sold back is refused (also on chain, see `evidence/mainnet.md`), and 20 of the project's own
  swaps settled exactly as previewed (`docs/MEASURED.md`). They are called "our own" so they are not read as user activity.
- The video length (153 s) and every other scene keep their timing; the other screens are captured again in the same run.

## Consequences

- `/demo.mp4` redirects to a new versioned name, because the name comes from the file's hash.
- The closing scene still makes no numeric claim, so later measurements do not require another recording.
