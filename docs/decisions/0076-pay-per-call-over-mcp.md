# Pay per call over MCP: one transfer pays for one tool call

- Status: accepted
- Date: 2026-12-13

## Context

Decision 0075 reads the payment header in a hook that runs on every request. A `POST /mcp` request is one request to
that hook, but each tool call inside it reaches its REST route through a second, in-process request, and the MCP
server did not pass `x-kawal-payment` on to it. So a client that put the header on an MCP request had the transfer
marked as used by the outer request while the tool call it wanted ran under the free per-IP limits: the payment
bought nothing. An `initialize` or `tools/list` request with the header used the transfer up the same way.

## Decision

- The payment hook does not read the header on `/mcp` itself.
- The MCP server passes `x-kawal-payment` on to the route a tool call reaches, with the address, language, internal
  and API key headers it already passed. The route's own request reads it exactly as a REST call would.
- So over MCP one transfer pays for one tool call. A request that calls no tool leaves the transfer unused; a second
  tool call with the same hash gets the route's 402 `used` answer back as a tool error.

## Consequences

- Pay per call works the same through the REST API and the MCP tools; the README no longer says "not yet MCP".
- A client that sends one hash on every MCP request pays for its next tool call only; it needs a new transfer for the
  call after that. This matches the REST rule and is stated in the error the tool returns.
- Not changed here: a transfer is a bearer ticket, not bound to the payer's signature, and it is
  marked used before the call it pays for succeeds.
