# Submission material: QIE Mainnet Hackathon 3.0

> Fields of the event form at https://hackathon.qie.digital/, in the order of the form, copied field by field by the
> participant. Who writes each field follows `POLISI-AI.md`. Numbers come from `docs/MEASURED.md`. The Description
> is checked by a machine before submitting; the participant presses Submit by hand.

## Manual checklist (a machine cannot check these)

- [ ] Official rules read again on the day (close time, video limits, tracks).
- [ ] `POLISI-AI.md` matches the official text.
- [ ] YouTube video is Public and marked "No, it's not made for kids".
- [ ] Live app opened from a private window and from a phone.
- [ ] Repository is public; README names the event, explains how to run it and carries the AI disclosure.
- [ ] Contract addresses in the Description match `config/mainnet.json` and `/judge`.
- [ ] Every claim is true and can be checked; what was not tested is under Limitations in the README.

---

## Team Name
Kawal

## Project Name
Kawal

## Category
Developer Infrastructure & Tooling

## Website
https://kawal.sasateguh.com

## GitHub
https://github.com/aimanmalib/kawal

## Video
The YouTube link, pasted by the participant after the upload.

File to upload: `docs/hantar/video/kawal-demo.mp4` (153 s, 1920×1080, subtitles in `kawal-demo.srt`). YouTube
description:

> Kawal shows what a transaction will do on QIE mainnet before you sign it. Live app: https://kawal.sasateguh.com.
> Check every claim in five minutes: https://kawal.sasateguh.com/judge. Code: https://github.com/aimanmalib/kawal.
> The narration is a synthetic voice; every screen is captured from the live app.

## Description

Kawal shows you what a transaction will do before you sign it on QIE.

QIE's public RPC has no simulation or trace methods, so wallets cannot preview a transaction. The usual safety tools
do not support chain 1990. People on QIE sign blind.

Kawal runs your transaction on a fresh copy of QIE mainnet and tells you in plain words what leaves your wallet, what
comes in, who gets permission to spend, and what looks wrong.

For swaps on Qiedex it goes one step further. Our router contract reverts the swap if the real result is worse than
the preview, if the token takes more tax than you allowed, if the price is too far from the QIE Oracle, or if a small
test sale of the token fails.

It also lists and revokes old approvals, watches a wallet or a QIELend position and sends alerts, and gives developers
an SDK, an API and an MCP server for AI agents.

Live today at kawal.sasateguh.com on QIE mainnet. KawalRouter (0xf1Cb8268B40Cc6cb11B5eaa1D2A2c0489600C17A) and
KawalAttest (0x8EcF03f81E14838Ba091eb99c0b535FA172FdDB7) are deployed and verified on the explorer; the router has
refused two test buys on chain, and the verdicts of 17 Qiedex tokens are attested. In the published measurement,
16 tokens were checked by a real buy and sell on a copy of the chain and 50 recent mainnet transactions were
previewed with a median answer of 5.3 s. The
contracts pass 91 tests with 100% line coverage. Open source, MIT.

Built with AI coding agents, which this hackathon encourages. I run the service and I am responsible for it.

## Links not used
LinkedIn, Twitter/X, Discord and Telegram are left empty unless the participant adds their own.
