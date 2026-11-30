# Each page has its own title and a summary for readers without JavaScript

- Status: accepted
- Date: 2026-11-30

## Context

Kawal's web app is a single-page app. Every path returned the same HTML: the title "Kawal", the same description and
an empty `<div id="root">`. An independent review on 30 Nov found that readers which do not run JavaScript, such as
crawlers, link previews and the AI tools judges use to read projects, saw a 1.7 KB shell with nothing about the page,
and that a browser tab said "Kawal" on every page.

## Decision

`config/pages.json` names each page of the app (by the web router's route names): the server's path pattern, the
message keys of its title and description, and the links and contracts every summary lists.

- The server writes the page's title, its description, `<html lang>` in the reader's language, and a short summary
  inside `#root`: the page's name and description, what Kawal is, links to the main pages, `llms.txt`, the OpenAPI
  description and the source, and Kawal's contracts on QIE mainnet with explorer links. All text comes from the message
  files in English and Malay; nothing is typed in code.
- The app's stylesheet hides the summary, and React clears `#root` when it starts, so people with JavaScript see only
  the app. No inline script or style is added, so the Content-Security-Policy is unchanged.
- The app sets the same title (from the same file) when it starts, on every page change and when the language changes.
- The config loader refuses a `pages.json` with no catch-all page, a path that is not a regular expression, an unknown
  contract or a message missing in any language. A web test checks that the server's path patterns and the app's router
  name the same page for every path.

## Consequences

- Readers without JavaScript get a real page; tabs, history and bookmarks show the page's name.
- A new page needs an entry in `config/pages.json` (the web test fails without one).
- The link preview card (Open Graph) is unchanged: it stays the site's card, with the token address on token pages.
- Undo: remove `config/pages.json` with its loader and restore `renderPage` to inserting only the preview tags.
