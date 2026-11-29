# Submission material: QIE Mainnet Hackathon 3.0

> Fields of the event form at https://hackathon.qie.digital/, in the order of the form, copied field by field by the
> participant. Who writes each field follows `POLISI-AI.md`. Numbers come from `docs/MEASURED.md`. The Description
> is checked by a machine before submitting; the participant presses Submit by hand.

## Manual checklist (a machine cannot check these)

- [ ] Official rules read again on the day (close time, video limits, tracks).
- [ ] `POLISI-AI.md` matches the official text.
- [ ] The video link opens without signing in (Google Drive: "Anyone with the link" can view).
- [ ] Live app opened from a private window and from a phone.
- [ ] Repository is public; README names the event, explains how to run it and carries the AI disclosure.
- [ ] Contract addresses in the Description match `config/mainnet.json` and `/judge`.
- [ ] Every claim is true and can be checked; what was not tested is under Limitations in the README.

---

## Team Name
Kawal (solo student)

## Project Name
Kawal

## Category
Developer Infrastructure & Tooling

## Website
https://kawal.sasateguh.com

## GitHub
https://github.com/aimanmalib/kawal

## Video
The Google Drive link of the file below, shared as "Anyone with the link can view" at the moment of submitting.

File: `docs/hantar/video/kawal-demo.mp4` (97.6 s, 1920×1080, subtitles in `kawal-demo.srt`), also served at
https://kawal.sasateguh.com/demo.mp4.

Video title:

> Kawal: know what a QIE transaction will do before you sign (QIE Mainnet Hackathon 3.0)

Video description:

> Kawal previews any transaction on QIE mainnet before you sign it. Its router contract reverts a swap that breaks the
> limits you saw, and the Kawal Guard extension shows the same preview on any dApp before your wallet opens.
>
> Live app: kawal.sasateguh.com
> Check every claim in five minutes: kawal.sasateguh.com/judge
> Code (MIT): github.com/aimanmalib/kawal
>
> Built for QIE Mainnet Hackathon 3.0, Developer Infrastructure and Tooling, by Aiman Malib, a diploma student in Malaysia.
> The narration is an AI clone of my own voice. Every screen is real: the live app, a public QIE RPC answer, the SDK
> example, a live MCP answer and the Kawal Guard extension on a dApp page that has no Kawal code.
> Music: Sascha Ende, ende.app (CC BY 4.0).

## Description

Kawal shows what a transaction will do on QIE before you sign it.

Check every claim, no wallet needed: https://kawal.sasateguh.com/judge
Live app: https://kawal.sasateguh.com · Deck: https://kawal.sasateguh.com/pitch · Docs, SDK and API: https://kawal.sasateguh.com/docs · Code (MIT): https://github.com/aimanmalib/kawal

I'm Aiman, a diploma student in Malaysia and the only person behind Kawal. On QIE a wallet cannot preview a transaction. All five public RPC endpoints answer eth_simulateV1, debug_traceCall and trace_call with error -32601. GoPlus and honeypot.is do not support chain 1990. People approve and swap without seeing the result.

What Kawal does on mainnet today:
- Preview. Kawal runs a pasted transaction on a fresh fork of QIE mainnet and says in plain words what leaves your wallet, what comes in and who gets permission to spend. 16 rules flag things like an unlimited approval. The median answer took 3.9 s over 50 mainnet transactions.
- Token check. Kawal buys, transfers and sells a little of any QIE Dex token on the fork and reports the tax at each step.
- Guarded swap. KawalRouter wraps a QIE Dex swap and reverts it on chain if you would get less than previewed, the token takes more tax than allowed, the price strays too far from the QIE Oracle, or a small trial sale fails in the same transaction. If an oracle feed is stale, the quote says so and relies on the trial sale.
- Kawal Guard, a browser extension. On any dApp, unchanged, a transaction on QIE opens Kawal's preview before QIE Wallet or any other wallet does. On the official QIE Dex stake and swap pages and QIE Bridge, it opened first each time (stand-in wallet, nothing sent).
- Approvals, QIELend health and wallet alerts, without an account.
- For builders: an SDK, a REST API and an MCP server with five read-only tools for AI agents.

QIE parts it uses, all five that the judging bonus names: QIE Wallet (found by its wallet id me.qiewallet and listed first), QIE mainnet (all five RPC endpoints), QIE ID (.qie names, read from the QIE ID zone contract), QIE Dex (router, factory and pairs) and QIE Oracle price feeds. It also covers QIE Stable Coin and QIELend.

On chain, source verified on the explorer:
KawalRouter 0xf1Cb8268B40Cc6cb11B5eaa1D2A2c0489600C17A
KawalAttest 0x8EcF03f81E14838Ba091eb99c0b535FA172FdDB7
KawalLens 0xe4Ac4F36bF64d9D3B5Bd0F0852433992D8f9B1C9
The router has taken 35 calls: 33 went through and 2 were refused, one for tax (0xf718d738966af3b7e8fb153e14d500e02bb1bdea99060305f3670e80e86c9ba4) and one because the trial sale failed (0x048c5edc9c7b85338b6ea7a8c70b7f9cd7000f7ee7224ffa406e8c540bd83c65). 20 swaps sent exactly as the site quoted them delivered the previewed amount to the unit. A daily job has written token verdicts to KawalAttest every day since 25 Nov, readable by any wallet or contract without calling Kawal.

Tests: 572 pass on a clean checkout. 91 are contract tests with 100% line coverage. The other 481 cover the API, the web app and the SDK.

Business: Guard reaches users on dApps that never integrated Kawal. Planned prices in QIE Stable Coin: free for people; 25 a month for dApps and AI agents; 250 for wallets; nothing is charged during the beta. What I ask from QIE: a talk with the QIE Wallet team about showing Kawal's preview in its signing screen.

Where it stands, honestly: every transaction above came from my own three wallets, and no outside wallet has used the guarded swap yet. /stats counts real use without my own traffic; my 90-day targets are in the repo.

Built with AI coding agents (Claude Code), which the FAQ encourages: they planned and wrote Kawal under rules I set. I paid for the mainnet deployment and I pay for the server. I answer for every claim here.

## LinkedIn
https://www.linkedin.com/in/aimanmalib

## Twitter/X
@aimanmalib_

## Telegram, Discord
Left empty unless the participant adds their own. Every field of the form can be read by the public.
