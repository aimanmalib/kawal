# 0003. API skeleton, configuration loading and the anvil pool

- Status: accepted
- Date: 2026-11-15

## Context

The preview engine forks QIE mainnet with local `anvil` processes because the public RPC offers no simulation or
tracing methods. The PRD fixes the pool size (2), the hardfork (Shanghai), the per-request flow (reset, impersonate,
send, trace) and the limits (20 s, queue of 20). It leaves open how the forks are reached, how configuration is
validated and which toolchain versions are used.

## Decision

- **Loopback TCP, not IPC.** Each fork listens on `127.0.0.1:<basePort + i>` (`config/limits.json` `pool`). The
  container publishes only the API port, so the forks are unreachable from outside, and the config schema rejects
  any non-loopback host. HTTP keeps the engine on the same client code as the upstream RPC.
- **No default CREATE2 deployer in forks** (`--disable-default-create2-deployer`). Record 0002 measured that QIE
  mainnet has no contract at the canonical CREATE2 address; a preview must not succeed where mainnet would fail.
- **Reset per job, rotate upstream on failure.** Every job starts with `anvil_reset` to the latest (or a pinned)
  block. A reset that fails with an RPC error moves to the next URL in `mainnet.json` `rpc` and remembers it; when
  all fail the pool raises `UpstreamUnavailableError`, which the simulate route turns into limited mode.
- **Timeouts replace the fork.** A job that exceeds `simulate.timeoutMs` is answered with 504 and its fork is killed
  and restarted, since it may still be executing. Crashed forks restart up to `pool.maxRestarts` times.
- **Validated configuration.** `apps/api/src/config.ts` validates `config/*.json` with zod at start-up and fails
  with the path of the bad value. Upstream RPC and explorer URLs must be HTTPS.
- **Toolchain pins.** TypeScript 6.0 (typescript-eslint does not yet support 7.x), Fastify 5, viem 2, zod 4,
  vitest 5, ESLint 10. esbuild's install script is skipped (`allowBuilds`), since its platform binary is an
  optional dependency.
- **Two test suites.** The default vitest suite is offline and drives the pool with replies recorded from anvil
  1.8.7 (`apps/api/test/fixtures/anvil-rpc.json`). `pnpm --filter @kawal/api test:live` starts real forks.

## Consequences

- The pool holds no state between jobs; each preview pays one reset (about a second against the public RPC).
- Changing pool size, ports or timeouts is a config edit, not a code change.

## Rollback

The pool sits behind `AnvilPool.run`; another fork backend can replace it without touching routes.
