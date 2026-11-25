# Demo video script

The demo video is `docs/hantar/video/kawal-demo.mp4`: 88.5 s, 1920×1080, 30 frames per second, English narration with
burned-in subtitles and the same subtitles in `kawal-demo.srt`. A copy is served at https://kawal.sasateguh.com/demo.mp4.
The narration is a synthetic voice: an AI clone of the author's own voice, made with a text to speech service (see
`POLISI-AI.md`). The name card and the end card say so too. The lines are in `NARATOR.md`; ADR 0046 records why the
video is built this way.

Every screen is real: screenshots of the live app at kawal.sasateguh.com and of the QIE explorer, the raw answer of a
public QIE RPC endpoint, the source of `examples/preview-before-sign.ts` and one real answer of the Kawal MCP endpoint.
Nothing is mocked up. Every transaction shown was sent by the project's own wallets and is labelled internal.

## Scenes

| Time | On screen | Title on the left |
|---|---|---|
| 0:00.0 to 0:07.9 | Terminal: `curl` asks the first public QIE RPC endpoint for `eth_simulateV1`; the real error answer appears in red. | You sign blind. |
| 0:07.9 to 0:18.0 | `/tx`: the preview of an unlimited `QUSDC` approval to an address with no code is already on screen; the two warnings are outlined. | Know what it does before you sign. |
| 0:18.0 to 0:23.1 | Name card: Aiman Malib, Malaysia, and the voice label. | — |
| 0:23.1 to 0:34.4 | `/swap`: a live quote for 0.04 QIE of `QUSDC` and the limits the router will enforce (outlined), then the first swap of `evidence/swaps.md` on the QIE explorer: 0.006131 QUSDC previewed and delivered (outlined). | Its limits go into the transaction. |
| 0:34.4 to 0:44.9 | `/swap`: the quote for the test token ("test, do not buy") says the router will refuse it (outlined), then the refused buy on the QIE explorer, status Failed (outlined). | Refused on chain if it cannot be sold back. |
| 0:44.9 to 0:57.2 | `/tokens` with names, verdicts and attestation blocks, then one token report and its "Attested on chain" line (outlined). | Every verdict, also on chain. |
| 0:57.2 to 1:07.0 | `examples/preview-before-sign.ts` with the `wrapProvider` line lit, then a real `tools/call` answer from `https://kawal.sasateguh.com/mcp` (excerpt). | The same check for dApps and agents. |
| 1:07.0 to 1:16.7 | Three numbers from `docs/MEASURED.md`: 3 contracts with verified source, 35 calls to KawalRouter (2 refused), 470+ tests. | Every number from a script. |
| 1:16.7 to 1:22.7 | The home page "Use so far" table: zero from outside the project, beside the project's own wallets and swaps. | Nobody outside the project yet. |
| 1:22.7 to 1:28.5 | `/judge`, then the end card: Kawal, "Know before you sign.", kawal.sasateguh.com, the voice label. | Every claim, checkable. |

Both `/swap` quotes are asked as the project's demo wallet through a read-only stand-in wallet, so nothing is signed or
sent while recording. The explorer screenshots are cut at the left edge of the page content.

## How to make it again

The source of the video is the `video/` folder; `video/JANA.json` records the build (engine version, voice, line hashes,
loudness, and the SHA-256 of the MP4, which is the SHA-256 of `docs/hantar/video/kawal-demo.mp4`).

1. `node scripts/capture-video.ts <folder>` writes the screenshots (1280 CSS px wide at scale 1.5), the boxes of the
   elements each scene points at, two `/swap` quotes, two QIE explorer pages, the RPC answer and the MCP answer (copied into
   `video/assets/`).
   Requests to the app carry `x-kawal-internal: 1`, so they are not counted in `/stats`.
2. `video/skrip.json` holds the narration lines of `NARATOR.md`. They are turned into speech with word timings; the
   audio and timings are kept in `video/work/suara/`, keyed by a hash of the text and the voice, so the same text is never
   spoken again.
3. `video/index.tmpl` (scenes) and `video/filem.json` (line start times, titles, subtitle rules) make `video/index.html`: one HTML stage that
   draws each frame as a pure function of time, with the screenshots inside a browser frame, the cursor, the titles and
   the subtitles. Hyperframes checks the stage and renders it frame by frame in headless Chrome.
4. The final pass normalises the narration to -16.5 LUFS with true peak at or below -1.5 dBTP, writes `video/demo.mp4`
   and `video/JANA.json`, and the MP4 is copied unchanged to `docs/hantar/video/kawal-demo.mp4`. `kawal-demo.srt` is
   made from the subtitle clips in `video/index.html`.
5. Checks before submission: length under 120 s, no pause of 1.5 s or more, 1920×1080, audio as long as the picture, loudness and peak as above,
   no black or frozen picture in the first 15 s, subtitles next to the file.
