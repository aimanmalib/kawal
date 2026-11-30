# AI usage

How AI was used to build Kawal, what it did not do, and how a judge can check each point from this repository.
The hackathon FAQ encourages AI-assisted development; the full policy note is
[`docs/hantar/POLISI-AI.md`](docs/hantar/POLISI-AI.md).

## Disclosure

I'm Aiman Malib, a diploma student in Malaysia and the only person behind Kawal. I build with AI coding agents (Claude Code) that run on my own server.
The hackathon FAQ encourages AI-assisted development. For Kawal, I chose the problem, set the rules every part follows
(both languages, every number measured, no invented users) and decided what to build and when. AI planning sessions
wrote the specification under those rules, and separate AI review sessions challenged the design before and during the
build. The agents wrote the code from that specification, with its tests and documentation. I registered for the event
and paid for the mainnet deployment. I pay for the server Kawal runs on, I can explain the architecture, and I am
responsible for this project. Every claim here can be checked on QIE mainnet at /judge. The narration in the demo video
is an AI clone of my own voice.

Where the agents ran: on the author's own server, except seven commits on 22 and 23 Nov (`d6bef0a` to `c62bd7e`, author
"Claude"), which came from Claude Code cloud sessions working on the same repository.

## Tools

| Tool | Used for | How to check |
|---|---|---|
| Claude Code (AI coding agent) | Planning sessions that wrote the specification under the rules the author set; writing the contracts, API, web app, SDK, tests, scripts and documentation | Commits made by the agent end with a `Co-Authored-By: Claude …` trailer: `git log --grep='Co-Authored-By: Claude'` |
| Separate AI review sessions | Challenging the written specification and design before and during the build | The design choices made are recorded in [`docs/DECISIONS.md`](docs/DECISIONS.md) |
| Text to speech service | The narration in the demo video (an AI clone of the author's own voice) | Lines and timings in [`docs/hantar/NARATOR.md`](docs/hantar/NARATOR.md); subtitles in `docs/hantar/video/kawal-demo.srt` |

## What AI does not do

- **The running app calls no language model.** Previews, token checks, warnings and alerts are deterministic: they
  come from QIE mainnet data, an anvil fork of it, and the rules in [`config/`](config). Searching `apps/` and
  `packages/` finds no model provider client or API key.
- **The MCP endpoint does not contain a model.** `https://kawal.sasateguh.com/mcp` exposes read-only tools that never
  sign, for other people's AI agents to call; Kawal answers each tool by calling the matching REST route in the same process
  ([`apps/api/src/mcp/server.ts`](apps/api/src/mcp/server.ts)).
- **No screen in the demo video is generated.** Every screen is captured from the live app, or is a real answer from a
  QIE RPC endpoint or the Kawal MCP endpoint ([`scripts/capture-video.ts`](scripts/capture-video.ts)).
- **Public numbers come from scripts.** Each section of [`docs/MEASURED.md`](docs/MEASURED.md) is written by the
  `scripts/measure-*.ts` script it names; mainnet transactions are listed with their hashes in [`evidence/`](evidence).

## How the work is controlled

- The agents work from a written product specification that fixes scope, contracts, tests, deployment and deadlines.
  Design choices are recorded one per file in [`docs/decisions/`](docs/decisions); dated progress is in
  [`docs/BUILD-LOG.md`](docs/BUILD-LOG.md).
- Every change is a small commit in this repository, made during the event period. `pnpm gate`
  ([`scripts/gerbang-ujian.sh`](scripts/gerbang-ujian.sh)) runs lint, type checks, offline unit tests, translation key
  parity and the Foundry contract tests; live-chain suites (fork, mainnet) are run by hand and their results are
  recorded in [`evidence/`](evidence).
- All code is new in this repository. Libraries are declared dependencies in the lockfile.
- The project owner runs the agents on their own server, operates and pays for the service, and is responsible for
  the project.

## Limits

- The security notes in [`docs/SECURITY.md`](docs/SECURITY.md) are a self-review written during the build. There has
  been no external audit of the contracts or the service.
- AI review sessions are not a substitute for an audit.
