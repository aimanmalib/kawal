# 0001. Stack and repository layout

- Status: accepted
- Date: 2026-11-15

## Context

Kawal needs a transaction preview engine (QIE's public RPC has no simulation or tracing methods), a small set of
contracts on QIE mainnet, a web app that works on phones, an SDK and an MCP endpoint. It runs on one shared host with
limited disk and CPU, and must stay up for 90 days after the event.

## Decision

- **Contracts**: Foundry, Solidity 0.8.28, `evm_version = "shanghai"`, optimizer 200 runs. OpenZeppelin Contracts v5
  as a declared dependency (`ReentrancyGuard`, `SafeERC20`). No proxies, no owner, no admin functions.
- **API and engine**: Node 22 + TypeScript + Fastify + viem + better-sqlite3 in `apps/api`. Previews run on local
  `anvil` forks of QIE mainnet.
- **Web**: Vite + React + TypeScript in `apps/web`, built to static files and served by the API. No Next.js.
- **SDK**: `packages/sdk` (`kawal-sdk`), viem as a peer dependency, shipped as a tarball from the site and the release page, not through the npm registry.
- **Workspace**: pnpm workspaces (`apps/*`, `packages/*`); versions pinned in `pnpm-lock.yaml`.
- **Configuration**: values that may change (addresses, rules, limits, UI text in English and Malay) live in
  `config/*.json`. Code reads them; code does not hold them.
- **Layout**: `contracts/`, `apps/api/`, `apps/web/`, `packages/sdk/`, `config/`, `docs/`, `evidence/`, `deploy/`,
  `scripts/`, `examples/`.
- **Tests**: `scripts/gerbang-ujian.sh` is the single entry point (lint, type check, offline unit tests with recorded
  fixtures, `forge test` without fork, i18n key parity). Fork tests against live RPC run separately.

## Consequences

- One container image serves API, web and MCP; a second small process watches addresses.
- Fork-based previews cost CPU; the anvil pool is small and bounded by `config/limits.json`.
- Files stay under 800 lines; each non-obvious choice gets its own record in this folder.

## Rollback

Each part is replaceable behind the HTTP API. A contract change means a new contract plus a config update, never an
in-place upgrade.
