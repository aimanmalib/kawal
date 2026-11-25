# One AI disclosure text and a "Who built this" box

- Status: accepted
- Date: 2026-11-25

## Context

The AI disclosure existed in four slightly different wordings: the README, `docs/hantar/POLISI-AI.md`, the `/judge`
team step and the `/pitch` team slide. `AI_USAGE.md` had none, and none of them named the person behind the project.
A reviewer who compares them sees four claims instead of one, and has no one to contact.

## Decision

- The disclosure is one text, kept between `<!-- disclosure -->` and `<!-- /disclosure -->` in `POLISI-AI.md`. The
  README section "AI disclosure", the "Disclosure" section of `AI_USAGE.md` and the i18n key
  `web.common.aiDisclosure` carry it word for word; the Malay key is a faithful translation.
- `/judge` and `/pitch` render the same component (`WhoBuilt`): the name and public profiles from `config/team.json`,
  a one-line role, and the disclosure from `web.common.aiDisclosure`. Changing the name or a link is a config edit.
- The texts use the public name "Aiman Malib". `LICENSE` keeps the legal name "Muhammad Aiman" as the copyright holder.
  Age is not published.
- The sentence about the author testing the live app and walking judges through the architecture is not added until
  the author confirms it. The `POLISI-AI.md` paragraph that described that walkthrough is removed for the same reason.

## Consequences

- The project gate compares the four copies; an edit to one fails until all match.
- The team slide holds the full disclosure, so its print layout uses two columns; the `/pitch` print test checks that
  nothing runs past the 16:9 frame in English and Malay.

## Rollback

Restore the previous team keys in `config/i18n/*.json` and the slide points in `config/judge.json`, and drop the
component from the two pages.
