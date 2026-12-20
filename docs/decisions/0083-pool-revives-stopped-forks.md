# Revive stopped preview forks and log why a fork exited

- Status: accepted
- Date: 2026-12-20
- Supersedes: none — extends [0003](0003-api-skeleton-and-anvil-pool.md)

## Context

Both preview forks in kawal-api stopped around 17–18 December and stayed stopped for three days. Every token check on
the site answered HTTP 503 `pool_unavailable`, and the daily attestation failed because it asks the API for a token
report. `/healthz` kept answering `ok: true` with `pool.ready: 0`, so the container stayed healthy and nothing restarted
it. A manual `docker restart kawal-api` brought both forks back within 30 s.

The pool in `apps/api/src/engine/pool.ts` had three ways to lose a slot for good:

- `restarts` counted every exit over the life of the process and was never reset, so five crashes spread over days
  (`pool.maxRestarts` is 5) stopped the slot.
- A fork that did not answer within `startupTimeoutMs` was killed as "stopping", so its exit did not restart it, and the
  error was swallowed by the caller.
- Nothing ever tried a stopped slot again.

Why anvil exited could not be found: the pool started anvil with `stdio: 'ignore'` and did not record the exit code or
signal. The container was not out of memory.

A side effect in `apps/api/src/server.ts`: the token board sweep only started after the pool started, so a pool that
failed at boot also stopped the sweep for the life of the process.

## Decision

- New key `pool.reviveSeconds` in `config/limits.json` (60). A slot that stopped — restart budget spent, or fork not
  started within `startupTimeoutMs` — is launched again after this long, without limit, until the pool is stopped. A
  failed attempt schedules the next one after the same period. `stop()` cancels every scheduled revive.
- `restarts` now counts exits since the slot last finished a job, or since it last stayed ready for `reviveSeconds`. A
  fork that crashes in a tight loop is still limited to `maxRestarts` quick restarts, then one launch per `reviveSeconds`.
- anvil's stderr is piped and its last 2,000 characters are kept. Each unexpected exit logs the slot, exit code, signal,
  restart count and that stderr tail as a warning (`preview pool fork_exit`); a fork that did not start in time logs
  `fork_start_failed`, and each revive logs `fork_revive`.
- `stats()`, and so `/healthz`, gains `revivingInMs`: milliseconds until the next revive, or `null`. `ok` is unchanged —
  [0082](0082-sparse-healthchecks.md) keeps `/healthz` at 200 because Docker does not restart an unhealthy container.
- The board sweep starts whether or not the pool started; items it could not check run again after
  `boardRetryMinutes`.
- `apps/api/test/pool.test.ts` covers a spent budget that revives, a fork that did not start in time and is tried again,
  the budget reset after a finished job and after a ready period, `stop()` cancelling a revive, and the exit log. The test
  that used to confirm the slot stayed stopped now checks that it answers `PoolUnavailableError` until the revive, then
  works.

## Consequences

A stopped fork comes back within about a minute (60 s plus up to `startupTimeoutMs` to start) instead of waiting for a
person to restart the container. When the upstream RPC is down, the pool tries again once a minute per slot, which is
light. The next time a fork exits, the API log says why.

Rollback: `git revert` the commit and `bash deploy/deploy.sh --rollback` to the previous image. `reviveSeconds` has a
default, so an older `limits.json` without the key still loads.
