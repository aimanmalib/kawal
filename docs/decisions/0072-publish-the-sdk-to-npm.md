# Publish kawal-sdk to npm; the site keeps serving the same tarball

- Status: accepted
- Date: 2026-11-30

## Context

`kawal-sdk` was served only as a tarball from the live site (`/sdk/kawal-sdk-0.1.0.tgz`), because the project began
without an npm account. Builders expect `npm install <name>`: a tarball address ties every install to the site
staying up, does not show in npm search, and gives no public download count.

## Decision

Publish the same package to npm as `kawal-sdk`, from the author's npm account, starting at 0.1.0. The site keeps
serving the tarball, built from the same source by `pack:site`, so links already given keep working. The package
carries the repository's `LICENSE` (copied in at build time, not tracked twice) and names its repository, issue
tracker and keywords in `package.json`.

The author publishes by hand (`pnpm --filter kawal-sdk run build`, then `npm publish`); CI holds no npm token.

## Consequences

- `npm install kawal-sdk viem` and `npx kawal-sdk check <token>` work without the site.
- A version on npm cannot be replaced: a fix ships as a new version, with `version` in `packages/sdk/package.json`
  raised before each publish.
- npm shows its own download counts; `/stats` keeps counting the site tarball only.
- npm's staged publishing added a placeholder version, `0.0.0-stage` ("Temporary package placeholder for staged
  publishing"), while it processed 0.1.0; `latest` points at 0.1.0, so `npm install kawal-sdk` gets 0.1.0.
- Undo: `npm deprecate kawal-sdk@<version> "<reason>"`; npm allows unpublishing only within 72 hours.
