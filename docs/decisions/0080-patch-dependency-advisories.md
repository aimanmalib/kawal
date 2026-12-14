# Patch the open dependency advisories

- Status: accepted
- Date: 2026-12-14

## Context

GitHub listed five open Dependabot alerts on `pnpm-lock.yaml`:

- `ws` 8.21.0 (high, runtime): memory exhaustion through unbounded automatic pong replies; fixed in 8.23.0. It comes
  in through viem, which pins `ws` to an exact version, so updating within ranges cannot move it.
- `cross-spawn` 7.0.6 (two high, Windows argument and command injection): fixed in 7.1.1. Reached through eslint and
  `@modelcontextprotocol/sdk`; both accept 7.1.x.
- `minimatch` 10.2.6 (two medium, development only): fixed in the 11.0 line. eslint 10.17 and typescript-eslint 8.75
  depend on `minimatch` ^11.

## Decision

- Update `cross-spawn` and `@eslint/config-array` in the lockfile within their existing ranges (7.1.2, 0.23.7).
- Raise the exact development pins `eslint` 10.14.0 → 10.17.0 and `typescript-eslint` 8.72.2 → 8.75.0, which moves
  every `minimatch` to 11.0.13.
- Add one pnpm override in `pnpm-workspace.yaml`, `"ws@<8.23.0": "8.23.2"`, rather than raise viem: a patch release of
  `ws` within 8.x changes less than a new viem minor release in the API, the web app and the SDK. The image build
  copies `pnpm-workspace.yaml`, so the override applies there too.

## Consequences

- No Dependabot alert stays open for the lockfile. The pinned viem version is unchanged.
- When viem is next raised, check whether its pinned `ws` is 8.23.0 or later and drop the override if so.
- Rollback: revert the commit; the previous image stays available through `deploy/deploy.sh --rollback`.
