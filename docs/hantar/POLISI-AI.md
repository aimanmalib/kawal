# AI use in Kawal

This note explains how AI is used to build Kawal and how that fits the hackathon rules. It is kept current until
submission day; every sentence must be true when the project is submitted.

## What the event says

- FAQ: "Yes, AI-assisted development is encouraged. Teams must fully understand and maintain their code and be able to
  explain architecture to judges."
- Disqualified: "AI-Generated Projects — Projects with minimal developer contribution or effort".

## How Kawal is built

- AI coding agents (Claude Code) run on a server operated and paid for by the project owner.
- The agents work from a written product specification that fixes scope, contracts, tests, deployment and deadlines.
- Separate AI review sessions challenged that specification before the build started.
- Every change is a small commit in this repository, made during the event period. Each commit passes an automated gate
  (scope, secrets, tests) before it is accepted.
- All code is new in this repository. Libraries are declared dependencies in the lockfile; no code is copied from
  other projects or earlier hackathons.
- The running app does not call any language model. Answers are deterministic and come from QIE mainnet data and the
  rules in `config/`.
- The narration in the demo video is a synthetic voice made with a text to speech service. Every screen in the video
  is captured from the live app or is a real answer from a QIE RPC endpoint or the Kawal MCP endpoint
  (`scripts/capture-video.ts`).

## Understanding the code

The owner reads a plain-language architecture walkthrough of the system and tries the live app on QIE mainnet before
submitting. `docs/ARCHITECTURE.md` is the reference used to explain the architecture to judges.
