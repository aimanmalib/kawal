# 0033 — AI usage file at the repository root

- Status: accepted
- Date: 2026-11-23

## Context

Judges look for how AI was used at the root of a repository. The README section and `docs/hantar/POLISI-AI.md` say
what the rules are and how Kawal is built, but not which tools were used for what or how to check each statement.

## Decision

- `AI_USAGE.md` at the root lists each AI tool, what it was used for and a command or file that shows it, then what AI
  does not do in Kawal (no model in the running app or the MCP endpoint, no generated screens, public numbers from
  scripts) and the limits (self-review only, no external audit).
- Every statement points to something in this repository. A statement that cannot be checked here is left out.
- `docs/hantar/POLISI-AI.md` stays the single policy text; the README section links to both.
