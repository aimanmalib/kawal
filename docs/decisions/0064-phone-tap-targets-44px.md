# Every standalone link and button is at least 44 px tall on phones

- Status: accepted
- Date: 2026-11-30

## Context

Measured in WebKit with the iPhone 13 profile, the live pages still had standalone links and buttons under 44 px:
7 on the home page (block and transaction chips, "Check a token", the logo), 40 on `/judge` (the "Four ways in"
links, the list of checks, the addresses), 3 on `/swap` and 3 on `/tokens`. A reviewer also counted the boxed icons
beside "Who it is for" against the design.

## Decision

- `apps/web/src/styles/tap.css`, loaded after every other sheet, raises those links and buttons to 44 px on narrow
  screens (below 66 rem, the phone header's breakpoint) without changing wide screens.
- "Who it is for" drops its icon boxes; each row is the heading, the text and the link.

## Consequences

After the change the same measurement finds none on `/`, `/judge`, `/swap`, `/tokens`, `/approvals` and `/stats`
of the live site; the address links of any definition list (`dd.mono a`, on `/docs` and the token pages too) follow; on `/pitch` one link inside a slide frame stays smaller so the slide keeps its layout. Chips and links are
taller on phones.
