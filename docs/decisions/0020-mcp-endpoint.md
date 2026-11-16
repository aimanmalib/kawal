# 0020 — MCP endpoint for AI agents

Date: 2026-11-16. Status: accepted.

## Context

PRD 4.10 asks for an MCP server at `/mcp` (Streamable HTTP, stateless, `@modelcontextprotocol/sdk`) with five
read-only tools: `kawal_simulate_transaction`, `kawal_check_token`, `kawal_list_approvals`, `kawal_lend_health`,
`kawal_network_status`, and for `/docs` to show how to install it next to the official QIE Wallet MCP.

## Decision

- `@modelcontextprotocol/sdk` 1.32.2. Each `POST /mcp` builds a fresh `McpServer` and a
  `StreamableHTTPServerTransport` with no session id generator and JSON responses (no SSE stream to keep open).
  `GET` and `DELETE /mcp` answer 405 with a JSON-RPC error, as the spec allows for a server without sessions.
- Each tool answers by calling its REST route in the same process (`app.inject`), carrying the caller's socket
  address, `x-forwarded-for`, the CDN client header, the internal header and the language. One implementation per
  feature: validation, rate limits, `/stats` counting and wording are those of the REST route. A refused call
  (400, 404, 429, 503) is a tool result with `isError: true` and `<status> <error>: <message>`, not a protocol error.
- Tool titles, descriptions, argument descriptions and server instructions come from `config/i18n` (`api.mcp.*`);
  `?lang=ms` or `Accept-Language: ms` gives Malay. All tools carry `readOnlyHint: true`, `destructiveHint: false`.
- `POST /mcp` is listed in `/openapi.json` (tag `agents`), and `x-kawal.mcp` lists the tool names and the companion
  server. The companion's name and URL live in `config/mainnet.json` (`walletMcp`); `/docs` renders a client config
  naming both servers from that document.

## Consequences

- A new REST feature reaches agents by adding one entry to `TOOLS` in `apps/api/src/mcp/server.ts`.
- The inner call costs one extra in-process request; no network hop.
- Rollback: remove `registerMcp` from `app.ts`; the REST API is unaffected.
