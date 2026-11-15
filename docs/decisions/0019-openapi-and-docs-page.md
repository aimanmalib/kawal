# 0019 — /openapi.json and the /docs page

Date: 2026-11-15. Status: accepted.

## Context

PRD 4.10 lists `GET /openapi.json` with the REST routes; PRD 4.11 asks for a `/docs` page covering the SDK, the API,
MCP, contract addresses, limits and limitations. Split from the SDK slice (ADR 0018).

## Decision

- **The document is built at request time** by `apps/api/src/http/openapi.ts` from one operation table. Request body
  schemas are produced with `z.toJSONSchema` from the same Zod schemas the routes validate with (`simulateBody`,
  `swapQuoteBody`), rate limits and the `x-kawal.limits` block come from `limits.json`, and every summary,
  description and tag comes from `config/i18n` (`?lang=ms` gives Malay). Served at `/openapi.json` and, for clients
  that prefix every call, `/v1/openapi.json`; CORS open, `cache-control: no-cache` (the body depends on the language).
- **Drift test:** `apps/api/test/openapi.test.ts` scans the server source for `app.get|post|delete('/v1/…')` and
  requires every route to be documented and every documented operation to exist. Response bodies are described as
  `object` only; the TypeScript types in `kawal-sdk` remain the precise contract.
- **/docs** renders the document (routes grouped by tag, limits), takes contract addresses from the generated
  registry that `kawal-sdk/registry` ships (so the page cannot disagree with the SDK; Kawal's own contracts show
  "not deployed yet" until P2m fills `config/mainnet.json` and the registry is regenerated), the tarball name from
  `packages/sdk/package.json`, and the example from the type-checked `examples/preview-before-sign.ts` (`?raw`).
  If the document cannot be read, the SDK, addresses and limitations still show.
- **e2e fixtures** `e2e/fixtures/openapi-{en,ms}.json` are the server's own output; the API test fails when they
  differ (`UPDATE_OPENAPI_FIXTURES=1` rewrites them).
- **MCP** is not on the page yet; P3e adds its section next to the endpoint.

## Rollback

Remove `registerOpenApi` from `app.ts` and the `docs` route; nothing else depends on them.
