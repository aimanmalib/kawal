# Demo video script

The demo video is `docs/hantar/video/kawal-demo.mp4`: 153 s, 1920×1080, 24 frames per second, English narration with
burned-in subtitles and the same subtitles in `kawal-demo.srt`. A copy is served at https://kawal.sasateguh.com/demo.mp4.
The narration is a synthetic voice (see `POLISI-AI.md`).

Every screen is real: screenshots of the live app at kawal.sasateguh.com, the raw answer of a public QIE RPC endpoint,
the source of `examples/preview-before-sign.ts` and one real answer of the Kawal MCP endpoint. Nothing is mocked up.

## Scenes

| Time | On screen | Title on the left |
|---|---|---|
| 0:00.0 to 0:17.5 | Terminal: `curl` asks the first public QIE RPC endpoint for `eth_simulateV1`; the real error answer appears in red. | You sign blind. |
| 0:17.5 to 0:49.0 | `/tx` with an unlimited `QUSDC` approval to an address with no code. The cursor presses Preview; the result scrolls to the two warnings and to the table of changes. | Know what it does before you sign. |
| 0:49.0 to 1:07.0 | `/swap` with the router on mainnet: a real quote for 0.04 QIE of `QUSDC` scrolls to the amount out and the limits the router will enforce (outlined), then a quote for the trap test token is refused because its trial sale fails (outlined). | Refused on chain if it cannot be sold back. |
| 1:07.0 to 1:27.5 | `/tokens` board, then one token report: round trip (buy, transfer, sell), block number and facts read from the contract. | Measured with a real round trip. |
| 1:27.5 to 1:50.0 | `/approvals`, then `/watch` scrolled to the live market alerts, then `/lend`. | Revoke, watch and check health. |
| 1:50.0 to 2:14.0 | `examples/preview-before-sign.ts` with the `wrapProvider` line lit, then a real `tools/call` answer from `https://kawal.sasateguh.com/mcp` (excerpt). | The same check for dApps and agents. |
| 2:14.0 to 2:33.0 | `/judge` scrolling, then the end card: Kawal, "Know before you sign.", kawal.sasateguh.com. | Every claim, checkable. |

The swap scene was recorded again after the contracts went live on QIE mainnet. Both quotes are asked as the project's
demo wallet through a read-only stand-in wallet, so nothing is signed or sent while recording. The line "Twenty of our own
swaps settled exactly as previewed" is the measured result in `docs/MEASURED.md` (guarded swaps on mainnet); those swaps
are the project's own and are labelled internal.

## How to make it again

1. `node scripts/capture-video.ts <folder>` writes the screenshots (1280 CSS px wide at scale 1.5), the boxes of the
   elements each scene points at, two `/swap` quotes, the RPC answer and the MCP answer. Requests to the app carry `x-kawal-internal: 1`, so
   they are not counted in `/stats`.
2. The narration lines in `NARATOR.md` are turned into speech with word timings.
3. A single HTML stage draws each frame as a pure function of time (no CSS animation), with the screenshots inside a
   browser frame, the cursor, the titles and the subtitles. Playwright renders it frame by frame; ffmpeg joins the
   frames and the narration, normalised to -14 LUFS.
4. Checks before submission: length under 175 s, 1920×1080, loudness -14 ± 3 LUFS, no black or frozen picture in the
   first 15 s, subtitles next to the file.
