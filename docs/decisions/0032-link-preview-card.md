# 0032 — Link preview card written by the server

- Status: accepted
- Date: 2026-11-22

## Context

A link to the site shared in a chat app or on social media showed a title and a line of text but no picture, no
canonical URL and no language. Link preview crawlers do not run JavaScript, so the card has to be in the HTML the
server sends, and every URL in it has to be absolute. Crawlers cache a card image by its URL for a long time, so a
changed card under the same name can keep showing the old one.

## Decision

- `config/share.json` holds the card: the public `origin`, `twitterCard`, `ogLocale` per language and the image size,
  byte budget (`maxKb`) and path per language. `loadConfig` checks it with zod: the origin is https with no path, image
  paths are PNG files at the site root, and `ogLocale` and `image.paths` have exactly one entry per language in
  `config/i18n`.
- `renderPage` writes `og:url`, `og:locale`, `og:locale:alternate`, `og:image`, `og:image:type`, `og:image:width`,
  `og:image:height`, `og:image:alt` and `twitter:card` next to the existing title and description. The language is the
  one the request already resolves (`?lang=`, then `Accept-Language`, then English), so a link with `?lang=ms` shows the
  Malay card; `og:url` carries `?lang=` only for a language other than the default. The origin always comes from config,
  never from the `Host` header.
- The card images (`og-en.png`, `og-ms.png`, drawn by `scripts/render-og.ts`) are listed in `limits.json`
  `web.versionedFiles`, so `og:image` names a content-hashed file cached for a year and a redrawn card gets a new URL.
  The plain name stays an uncached redirect, as for the demo video (ADR 0023).
- The server refuses to start when a language's card image is missing from the built web app. A test reads the
  committed PNGs and checks their size against `image.width`, `image.height` and `maxKb`.

## Consequences

- Adding a language means adding its `ogLocale` and image path, then drawing its card; config loading fails until both
  exist.
- Changing the card text in `config/i18n` needs `node scripts/render-og.ts` run again and the new PNGs committed.
