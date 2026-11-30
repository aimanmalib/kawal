# Submission material: QIE Mainnet Hackathon 3.0

> Fields of the event form at https://hackathon.qie.digital/, in the order of the form, copied field by field by the
> participant. Who writes each field follows `POLISI-AI.md`. Numbers come from `docs/MEASURED.md`. The Description
> is checked by a machine before submitting; the participant presses Submit by hand.

## Manual checklist (a machine cannot check these), done on 30 Nov 2026

- [x] Official rules read again on the day (close time, video limits, tracks).
- [x] `POLISI-AI.md` matches the official text.
- [x] The video link (YouTube, unlisted) opens without signing in, checked signed out.
- [x] Live app opened without cookies and in WebKit on an iPhone 13 screen.
- [x] Repository is public; README names the event, explains how to run it and carries the AI disclosure.
- [x] Contract addresses in the Description match `config/mainnet.json` and `/judge`.
- [x] Every claim is true and can be checked; what was not tested is under Limitations in the README. An independent
  review on the last evening found wording that overstated two claims; both were corrected the same evening.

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
https://youtu.be/FXW3gpLDJcY (YouTube, unlisted, English subtitles): the final cut of 30 Nov (UTC), uploaded after an independent review.

File: `docs/hantar/video/kawal-demo.mp4` (97.6 s, 1920×1080, subtitles in `kawal-demo.srt`), the same cut, also served
at https://kawal.sasateguh.com/demo.mp4.

Video title:

> Kawal: know what a QIE transaction will do before you sign (QIE Mainnet Hackathon 3.0)

Video description:

> Kawal previews any transaction on QIE mainnet before you sign it. Its router contract reverts a swap that breaks the limits you saw, and the Kawal Guard extension shows the same preview on dApps that never integrated Kawal, before your wallet opens.
>
> Live app: https://kawal.sasateguh.com
> Check every claim in five minutes: https://kawal.sasateguh.com/judge
> Code (MIT): https://github.com/aimanmalib/kawal
> Telegram bot: @KawalQIEBot
>
> Built for QIE Mainnet Hackathon 3.0, Developer Infrastructure and Tooling, by Aiman Malib, a diploma student in Malaysia. Recorded on 29 Nov 2026; the measured numbers scene and its narration were updated on 30 Nov (UTC).
> The narration is an AI clone of my own voice. Every screen is real: the live app, a public QIE RPC answer, the SDK example, a live MCP answer and the Kawal Guard extension on a dApp page that has no Kawal code.
> Music: Sascha Ende, ende.app (CC BY 4.0).

## Description

Kawal shows what a transaction will do on QIE before you sign it. It is the preview layer that QIE's public RPC lacks, built as developer infrastructure: a REST API, an npm SDK, an MCP server for AI agents and a browser extension, with KawalRouter enforcing the limits on chain.

Check the main claims, no wallet needed: https://kawal.sasateguh.com/judge (or from a clone: node scripts/check-claims.mjs)
Live app: https://kawal.sasateguh.com · Deck: https://kawal.sasateguh.com/pitch · Docs and API: https://kawal.sasateguh.com/docs · Code (MIT): https://github.com/aimanmalib/kawal

I'm Aiman, a diploma student in Malaysia and the only person behind Kawal. On QIE a wallet cannot preview what a transaction will do through the public RPC: eth_call gives only the return value, and all five public RPC endpoints answer eth_simulateV1, debug_traceCall and trace_call with error -32601. GoPlus and honeypot.is do not support chain 1990. People approve and swap without seeing the result. QIE's own call for builders on 1 Nov asked for wallet security, transaction monitoring and DeFi risk tools (the message is linked in the README); Kawal is all three.

What Kawal does on mainnet today:
- For builders: an SDK on npm with a command line, a REST API, an embeddable verdict badge and an MCP server whose nine tools for AI agents never sign. For AI agents Kawal is a guardrail: they preview without signing, KawalRouter refuses on chain what breaks the quoted limits, and over the free limits they can pay per call through the REST API in QIE Stable Coin from their own wallet, with no account.
- Preview. Kawal runs a pasted transaction on a fresh fork of QIE mainnet and says what leaves your wallet, what comes in and who gets permission to spend. 16 rules flag things like an unlimited approval. The median answer took 3.9 s over 50 mainnet transactions. Replayed at the block before, previews matched 50 of the 50 most recent QIE Dex swaps by other wallets to the unit.
- Token check. Kawal buys, transfers and sells a little of any QIE Dex token on the fork and reports the tax at each step, or where it fails. Also on Telegram: @KawalQIEBot.
- Guarded swap. KawalRouter wraps a QIE Dex swap and reverts it on chain if you would get less than the quoted minimum, the token takes more tax than allowed, the price strays too far from the QIE Oracle, or a small trial sale fails in the same transaction. With a stale oracle feed, the trial sale guards instead.
- Kawal Guard, a browser extension. On a dApp that never integrated Kawal, a transaction on QIE from a browser wallet opens Kawal's preview before the wallet does. It did on the QIE Dex stake and wrap pages, QIE Bridge and QUSDC Stable (one run each, stand-in wallet, nothing sent), and with QIE Wallet itself, which also signed a guarded swap. QIELend's Content-Security-Policy blocks calls to Kawal; there Guard says so and lets the transaction go on.
- Approvals, QIELend health and wallet alerts, without an account, by web feed, webhook or Telegram (/watch in @KawalQIEBot).

QIE parts it uses, all five that the judging bonus names: QIE Wallet (found by its id me.qiewallet, listed first), QIE mainnet (all five RPC endpoints), QIE ID (.qie names, from its zone contract), QIE Dex (router, factory and pairs) and QIE Oracle price feeds, plus QIE Stable Coin and QIELend.

On chain, source verified on the explorer:
KawalRouter 0xf1Cb8268B40Cc6cb11B5eaa1D2A2c0489600C17A
KawalAttest 0x8EcF03f81E14838Ba091eb99c0b535FA172FdDB7
KawalLens 0xe4Ac4F36bF64d9D3B5Bd0F0852433992D8f9B1C9
KawalPlans 0x52897ccd297F936386023dEE270b5EA0a3EC03C8
By 29 Nov the router had taken 35 calls: 33 went through and 2 were refused, one for tax (0xf718d738966af3b7e8fb153e14d500e02bb1bdea99060305f3670e80e86c9ba4) and one because the trial sale failed (0x048c5edc9c7b85338b6ea7a8c70b7f9cd7000f7ee7224ffa406e8c540bd83c65). 20 swaps sent exactly as the site quoted them delivered the previewed amount to the unit. A daily job has written token verdicts to KawalAttest every day since 25 Nov, readable by any wallet or contract.

Tests: 755 pass on a clean checkout. 138 are contract tests with 100% line coverage and 100% branch coverage. The other 617 cover the API, the web app and the SDK.

Business: wallets pay for this layer elsewhere (Consensys bought Wallet Guard for MetaMask; Phantom bought Blowfish; sources in the README), and Guard reaches users on dApps that never integrated Kawal. Plans can be bought in QIE Stable Coin on chain through KawalPlans, live since 30 Nov with none bought yet: free for people; 25 a month for dApps and AI agents; 250 a month for wallets. A wallet with an active plan signs one message and gets an API key with 10× or 50× the free limits. Ask of QIE: a talk with the QIE Wallet team about showing Kawal's preview in its signing screen.

Honestly: no outside wallet has used Kawal's contracts yet; every transaction above is my own. /stats shows real use only; my 90-day targets are in the repo.

Built with AI coding agents (Claude Code) on my own server. I chose the problem, set the rules every part follows (both languages, every number measured, no invented users) and decided what to build and when; AI planning sessions wrote the specification and the agents wrote the code and tests. I paid for the mainnet deployment and the server, I can explain the architecture, and I answer for every claim here.

## LinkedIn
https://www.linkedin.com/in/aimanmalib

## Twitter/X
@aimanmalib_

## Telegram, Discord
Left empty unless the participant adds their own. Every field of the form can be read by the public.
