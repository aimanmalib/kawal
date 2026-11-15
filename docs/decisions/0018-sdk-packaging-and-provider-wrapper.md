# 0018 — kawal-sdk: packaging, registry and the provider wrapper

Date: 2026-11-15. Status: accepted.

## Context

PRD 4.10 asks for `kawal-sdk` (TypeScript, ESM + CJS, viem as a peer): `createKawal` with `simulate`, `checkToken`,
`approvals`, `lendHealth`, `quoteGuardedSwap`; `wrapProvider(eip1193, { onPreview })` with a built-in dialog in shadow
DOM; `kawal-sdk/registry` with the viem chain and typed addresses and ABIs; a tarball served by the site (K10, no npm
account); a 15-line example. K15: fail-open after 8 s, `failClosed: true` for integrators who want the opposite.
The PRD bundles `/openapi.json` and `/docs` into the same slice.

## Decision

- **Build.** esbuild bundles `src/index.ts` and `src/registry/index.ts` twice (ESM `.js`, CommonJS `.cjs`) with
  `viem` external; `tsc` emits declarations only. No new tool beyond esbuild, already in the lockfile through Vite.
  `exports` maps `.` and `./registry` for both formats.
- **Registry from config.** `scripts/gen-registry.mjs` writes `src/registry/generated.ts` from `config/mainnet.json`
  and the compiled Kawal contracts (`contracts/out`). It is committed, so the SDK builds without Foundry. A test
  compares the addresses with the config every run, and runs `--check` against the contracts when `contracts/out`
  exists. When P2m fills `kawal.router`, `attest` and `lens`, run `pnpm --filter kawal-sdk run gen` in the same commit.
  The QIEDEX, oracle and QIELend ABIs are short hand-written `parseAbi` fragments (standard Uniswap V2, Chainlink
  aggregator and Compound v2 signatures), not copied files.
- **Wrapper.** A `Proxy` around the injected provider intercepts only `eth_sendTransaction` on chain 1990 (read with
  `eth_chainId`), fills a missing sender from `eth_accounts`, and asks `onPreview(outcome)`; without it the built-in
  dialog decides in a browser and the request continues outside one (nobody to ask). Cancel throws EIP-1193 4001.
  Fail-open shows a non-blocking notice; `failClosed` throws instead.
- **Dialog.** Open shadow root (the dApp's CSS cannot reach it; tests and assistive tech can), every value written with
  `textContent`, colours as overridable CSS variables defaulting to the site palette, no blur, Cancel focused when the
  preview fails or carries a `danger` warning. Text in `src/i18n/en.json` and `ms.json`.
- **Distribution.** The image build runs `pack:site`, which writes `kawal-sdk-<version>.tgz` into the web directory;
  the site serves `/sdk/*.tgz` as `application/gzip` with `no-store` so the CDN never answers for the origin and every
  download reaches the existing `GET /sdk/*` counter of `/v1/stats`.
- **Split.** `/openapi.json` and the `/docs` page move to slice P3d2 so this slice ships whole and deployed.

## Consequences

- The tarball name is in two READMEs; a test fails when they disagree with `package.json`.
- The dialog is tested in WebKit (iPhone 13) and Chromium by bundling the SDK source into a blank page
  (`e2e/sdk-modal.spec.ts`), including a token symbol that is an HTML tag.
- Rollback: the SDK is additive; removing the `pack:site` step from the Dockerfile stops serving it.
