# The Telegram bot sends Kawal Watch alerts to a chat

- Status: accepted
- Date: 2026-11-30

## Context

Other QIE tools tell people within seconds when something happens to an address on chain. Kawal Watch (decisions 0015
and 0016) already detects a new token approval (A1), tokens or QIE sent out (A2) and a low QIELend health (A3) for a
watched address, but delivered them only as a web feed or a signed webhook, and @KawalQIEBot (decision 0067) only
answered token checks.

## Decision

- Three commands: `/watch <address or name.qie>` subscribes the chat, `/unwatch [address]` stops one or all of the
  chat's watches, and `/watches` lists them. In a group they work like `/check`: plain, or addressed to this bot
  (`/watch@KawalQIEBot`), never when addressed to another bot. They are in the command menu in English and Malay.
- The bot stays a client of the public API. `/watch` makes the same `POST /v1/watch` call as the /watch page; the bot
  then reads `GET /v1/watch/<id>/feed?lang=<chat language>` every `watch.pollSeconds`; `/unwatch` sends
  `DELETE /v1/watch/<id>` with the subscription's delete token. The alert's wording comes from the feed in the chat's
  language; the bot adds the address and a link: the explorer transaction, or the Watch page for an alert without
  one (QIELend health).
- Chats that watch the same 0x address share one subscription, deleted with the last watch. The API allows
  `subscriptionsPerIpPerDay` new subscriptions per network, and every bot subscription comes from the bot's network;
  when that is used up the bot says so and points to the Watch page, which counts the reader's own network.
- Kept per watch: the chat id, the address (and the .qie name asked for), the subscription id and delete token, the
  last alert sent (feed item id) and the chat's language, in `telegram-bot.sqlite` under `KAWAL_BOT_DATA_DIR`
  (node:sqlite, WAL). Without that variable, or when the file cannot be opened, watches stay in memory and the log says
  so. `/start` and `/help` say what is kept and that `/unwatch` deletes it. A chat that blocked or removed the bot
  (Telegram 403, or "chat not found") loses its watches at its next alert.
- Limits in `config/telegram.json` `watch`: `maxPerChat` watches; `pollSeconds`; `alertsPerPoll` alerts per chat per
  round, oldest first, the rest as one line per address with the explorer's page of the address. The cursor moves past
  what was sent or summed up; a failed send keeps it, so that alert is tried again next round. `/watch` also counts
  toward `perChatPerMinute`. `watch.enabled: false` takes the commands out of the menu and answers that alerts are off.
- Deploy: `kawal-bot` gets `KAWAL_BOT_DATA_DIR: /data` and mounts only `${KAWAL_DATA_DIR}/bot` there, not the whole
  data folder that `kawal-api` and `kawal-watch` share: the bot cannot read the API keys, the token board or webhook
  watches. `deploy/deploy.sh` creates `bot/` before the containers start.

## Consequences

An alert reaches the chat within about one watcher tick plus one bot poll. The bot container can now read and write
its own `bot/` subfolder of the data folder, and nothing else in it. `apps/api/test/telegram-watch.test.ts` covers the parsing in private chats and
groups, the limits, the alert text in English and Malay, the poll loop on a fake API and clock (a new alert is sent
once, the cursor moves, `/unwatch` stops it) and a round trip through the real Watch routes.

## Undo

Set `watch.enabled` to false in `config/telegram.json` and deploy. The kept watches stay in `telegram-bot.sqlite` until
the file is deleted; their API subscriptions stay until deleted with their tokens, and only feed readers notice them.
