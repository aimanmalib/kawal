# 0024 — Reading back a sent transaction by its hash

Date: 2026-11-17. Status: accepted.

## Context

The scope table lists `/tx/<hash>` (decode a transaction that already happened, from its receipt and the explorer)
as an optional module. Until now the home box answered a pasted hash with "not available yet". The module had to
fit in one short slice and must not change what a preview promises.

## Decision

- `GET /v1/tx/:hash` reads `eth_getTransactionByHash` and `eth_getTransactionReceipt` from the public QIE RPC. It
  does not re-execute anything, so a failed transaction is shown as reverted without a reason; the explorer link
  is there for the trace.
- The call and logs are decoded with the same order a preview uses (verified explorer ABI, built-in ABIs,
  common signatures). ERC-20 `Transfer` and `Approval` logs with three topics and a one-word amount become token
  transfers and approvals; ERC-721 logs (four topics) are listed as events only.
- Limits live in `config/limits.json` `txLookup`: requests per minute per client, logs decoded, token metadata
  reads, explorer lookups and the cache. Only mined answers are cached (a mined receipt does not change); pending
  answers are always read again. Nothing is written to disk.
- The page `/tx/<hash>` is loaded on demand, shows symbols from the chain as plain text, and links to the
  wallet's approvals when the transaction set one. Lookups are counted in `/stats` as `txLookups`.

## Consequences

- One more read route; it shares the public RPC with the other read pages and is rate limited on its own.
- A reverted transaction shows no reason. Replaying it on a fork at the parent block would give one; left out to
  keep the route cheap and the pool free for previews.
- The reverse `.qie` lookup (the other optional module) is not part of this decision.
