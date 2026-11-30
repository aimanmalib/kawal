# A Telegram bot answers token checks through the public API

- Status: accepted
- Date: 2026-11-30

## Context

The QIE community talks on Telegram, and the README listed "there is no Telegram bot" among Kawal's limits. A token
check is the use people reach for most, and it needs nothing from them but an address.

## Decision

- [@KawalQIEBot](https://t.me/KawalQIEBot) answers a token address (alone in a private chat, or after `/check`) with
  the report the site shows: the verdict and reasons in the reader's language (from Telegram's language code, English
  or Malay), the measured tax, the attestation block when there is one, and a link to the full report. `/start` and
  `/help` say what it does and that Kawal never asks for a wallet, keys or a phrase. In a group it answers only
  commands.
- It runs as its own container, `kawal-bot`, from the same image (`apps/api/src/bot-main.ts`), and long-polls
  Telegram, so nothing new listens on the public site. It asks the public Kawal API like any client: its checks count
  as use on `/stats`, and the API's own limits apply. `KAWAL_BOT_INTERNAL=1` marks the project's own tests of the bot
  as internal.
- Its only secret is the bot token. `deploy/deploy.sh` reads it from the host's keys folder and passes it to
  `kawal-bot` alone; `kawal-api` and `kawal-watch` still hold none. Without the token the bot starts and idles.
- Limits and addresses live in `config/telegram.json`; every text, the bot's commands and its profile descriptions
  live in `config/i18n` under `bot`. Nothing is stored: a per-chat counter in memory allows six checks a minute.

## Consequences

`apps/api/test/telegram-bot.test.ts` covers the parsing, the limit, the reply in both languages and the failure
answers. Turning the bot off: remove the token file and deploy again, or stop `kawal-bot`.
