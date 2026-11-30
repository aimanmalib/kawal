# AI use in Kawal

This note explains how AI is used to build Kawal and how that fits the hackathon rules. It is kept current until
submission day; every sentence must be true when the project is submitted.

## Disclosure

This is the one disclosure text. The README, `AI_USAGE.md`, `/judge` and `/pitch` carry it word for word.

<!-- disclosure -->
I'm Aiman Malib, a diploma student in Malaysia and the only person behind Kawal. I build with AI coding agents (Claude Code) that run on my own server.
The hackathon FAQ encourages AI-assisted development. For Kawal, I chose the problem, set the rules every part follows
(both languages, every number measured, no invented users) and decided what to build and when. AI planning sessions
wrote the specification under those rules, and separate AI review sessions challenged the design before and during the
build. The agents wrote the code from that specification, with its tests and documentation. I registered for the event
and paid for the mainnet deployment. I pay for the server Kawal runs on, I can explain the architecture, and I am
responsible for this project. Every claim here can be checked on QIE mainnet at /judge. The narration in the demo video
is an AI clone of my own voice.
<!-- /disclosure -->

## What the event says

- FAQ: "Yes, AI-assisted development is encouraged. Teams must fully understand and maintain their code and be able to
  explain architecture to judges."
- Disqualified: "AI-Generated Projects — Projects with minimal developer contribution or effort".

## How Kawal is built

- AI coding agents (Claude Code) run on a server operated and paid for by the project owner.
- The agents work from a written product specification that fixes scope, contracts, tests, deployment and deadlines.
- Separate AI review sessions challenged that specification before and during the build.
- Every change is a small commit in this repository, made during the event period. Each commit passes an automated gate
  (scope, secrets, tests) before it is accepted.
- All code is new in this repository. Libraries are declared dependencies in the lockfile; no code is copied from
  other projects or earlier hackathons.
- The running app does not call any language model. Answers are deterministic and come from QIE mainnet data and the
  rules in `config/`.
- The narration in the demo video is an AI clone of the author's own voice. Every screen in the video
  is captured from the live app or is a real answer from a QIE RPC endpoint or the Kawal MCP endpoint
  (`scripts/capture-video.ts`).

## Understanding the code

`docs/ARCHITECTURE.md` is the reference used to explain the architecture to judges.
