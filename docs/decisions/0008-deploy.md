# 0008 — Deploy: one container behind the host proxy

Status: accepted (P1f)

## Context

The site, the API and the preview forks must be public at `https://kawal.sasateguh.com`, rebuilt from a known
commit, cheap to undo, and must not hold any secret: Kawal only reads the chain.

## Decision

- **One image, one container (`kawal-api`).** A multi-stage `Dockerfile` builds the web app (Vite) and the API
  (`tsc -p apps/api/tsconfig.build.json`), then copies the API's production dependencies, `apps/web/dist` and
  `config/` onto `node:22-slim` pinned by digest. The image is built from a clean `git archive` of HEAD; the
  `.dockerignore` is an allow list.
- **anvil 1.8.7** comes from the official Foundry release tarball, checked with `ADD --checksum` (the SHA-256 also
  matches a locally installed 1.8.7 binary). The runtime image installs `ca-certificates`: anvil's TLS client
  reads the system store and cannot reach the RPC without it.
- **The API serves the web app** from memory (`apps/api/src/http/web.ts`): hashed assets for a year, `index.html`
  with `Cache-Control: no-cache, no-transform` (the CDN must not inject scripts or rewrite the page), a strict
  Content-Security-Policy from `config/limits.json` (`web`), status 200 on app routes and 404 elsewhere, and Open
  Graph tags per page (`/token/<address>` names the address, escaped). `/version.json` reports the commit, taken
  from the image label `kawal.commit` at deploy time.
- **Client address for rate limits:** the proxy is trusted (`KAWAL_TRUST_PROXY`, host value), which makes the
  request IP the CDN edge; the CDN's client header (`config/limits.json` `proxy`) is believed only when that edge
  is inside the CDN's published ranges.
- **Container limits:** 0.75 CPU, 1 GB, read-only root, tmpfs for `/tmp` and anvil's cache, data (explorer ABI
  cache) on a host bind mount. No published port; the proxy reaches it on the shared network.
- **`deploy/deploy.sh`** builds, recreates the container, installs the proxy route (`compress` with a low floor,
  http→https), waits for health, holds the previous image in a stopped container for `--rollback`, keeps only
  two images, and retries the public check (health 200 and `/version.json` = the deployed commit) for 90 s.
- **`deploy/uptime.sh`** (cron, 5 min) checks `/` and `/healthz`; two failures in a row send one warning,
  recovery one info line, each text at most once a day.

## Consequences

- Every deploy rebuilds from HEAD; a dirty tree is refused.
- The watcher (P3b) will be a second service in `deploy/compose.yaml` from the same image.

## Rollback

`deploy/deploy.sh --rollback` runs the previous image; removing the route file and the container takes the
site down without touching other services.
