# Check container health less often and more cheaply

- Status: accepted
- Date: 2026-12-16

## Context

The three containers ran their health checks every 30 s (kawal-api, kawal-watch) and every 60 s (kawal-bot). Almost all
of the CPU the containers used while idle went to these checks, and two of them did more work than needed:

- kawal-watch's check (`watch-health.js`) called `loadConfig()`, which loads the schema library and every config file
  to read two values from `limits.json`: about 0.30 s of CPU per check, against about 0.04 s for reading `limits.json`
  alone with `JSON.parse`.
- kawal-api's check used `fetch`, which loads its HTTP client on every run: about 0.12 s of CPU per check, against about
  0.05 s with `require('http').get`.

`deploy/deploy.sh` waited for kawal-api and kawal-watch, never for kawal-bot, and returned success even when a container
was not healthy, as long as the public `/healthz` answered.

## Decision

- kawal-api (image `HEALTHCHECK`): every 120 s, `--start-interval=2s`, start period 60 s, timeout 5 s, 3 retries, with
  `require('http').get` in place of `fetch`.
- kawal-watch and kawal-bot (`deploy/compose.yaml`): every 300 s, `start_interval: 2s`, start periods unchanged (60 s and
  90 s), timeout 10 s, 3 retries. The bot's check command and its 180 s heartbeat age are unchanged.
- `watch-health.ts` reads `limits.json` with `JSON.parse` from the same folder `defaultConfigDir()` uses and takes
  `watch.heartbeatFile` and `watch.heartbeatMaxAgeSeconds`; a missing file or invalid value is unhealthy. The watcher
  still validates the whole config when it starts.
- `deploy/deploy.sh` waits for all three containers to report `healthy` (up to about 120 s each, polled every 2 s), prints
  the seconds since start for each, and exits 1 with the rollback command when one is not.
- `apps/api/test/deploy-healthcheck.test.ts` parses the values (interval, retries, start period, start interval), runs
  `watch-health.ts` against fresh, stale and missing heartbeats, and checks that the deploy script waits for all three.

The start interval is what keeps deploys fast: during the start period Docker checks every 2 s, so each container shows
healthy within seconds of being ready, while the long interval applies only after that. It needs Docker Engine 25 or later.

## Consequences

The checks use roughly twenty times less CPU. A container that stops answering is marked unhealthy after up to 6 minutes
(kawal-api) or 15 minutes (kawal-watch, kawal-bot) instead of 1.5 to 3 minutes; `restart: unless-stopped` and the public
uptime check are unchanged. To undo, revert the commit and run `deploy/deploy.sh --rollback`; the rollback uses
`compose.yaml` from the working tree, so revert first.
