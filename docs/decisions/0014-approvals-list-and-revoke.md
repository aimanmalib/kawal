# 0014 — Approvals list and revoke

Date: 2026-11-15. Status: accepted.

## Context

PRD 4.7 asks for `GET /v1/approvals/<owner>`: Approval and ApprovalForAll logs with the owner in topic 1, read
through the explorer's getLogs (at most 1000 rows per answer), unique (token, spender) pairs, current values through
`KawalLens.allowances`, flags R01–R04 and age, and a revoke that the owner's wallet signs after an engine preview.
The page takes an address or a `name.qie` and works without a wallet. KawalLens is not on mainnet yet.

## Decision

- **Logs from the explorer, split on a full page.** One getLogs request per event (topic0 and topic1, `and`) over
  `[approvals.fromBlock, head]`. An answer with `explorerPageSize` rows is treated as possibly cut, and the window is
  halved and asked again. `approvals.maxExplorerRequests` bounds one lookup; past it, or past `maxPairs`, the answer
  says `truncated` and the page says that older approvals may be missing. Explorer errors answer 503.
- **Current values at one block.** The chain head block is read once; every allowance, `isApprovedForAll`, code check
  and token symbol is read at that block. With `kawal.lens` set the allowances come back in one `KawalLens.allowances`
  call; until then each pair is one `allowance` eth_call (bounded concurrency, `readConcurrency`). Pairs that are now
  zero or off are counted (`cleared`), not listed; pairs that do not answer are counted as `unreadable`.
- **One rule function.** R01–R04 now live in `rules/approval.ts`, used both by the preview (approvals a transaction
  grants) and by this list (approvals held now). A missing fact (RPC or explorer did not answer) never fires a rule,
  so an unreachable RPC cannot turn into a false "no contract code" (R02) danger.
- **ERC-721 single-token approvals are left out.** They carry the tokenId as a fourth topic, are cleared by any
  transfer of that item and cannot be revoked with `approve(spender, 0)`; ERC-20 allowances and operator approvals are
  the ones that let a spender drain a wallet.
- **Revoke.** Each item carries the exact transaction (`approve(spender, 0)` or `setApprovalForAll(operator, false)`).
  The page previews it through `POST /v1/simulate` from the owner (`assumeFunded` for gas) and offers "Sign" only when
  the connected wallet is the owner. Receipt polling stops after `approvals.revokeWaitBlocks` blocks.
- **Names.** `label.qie` (one level) is resolved with the registry's read-only `domainOwnerByName(label, "qie")`; a
  revert means not registered (404). The full address is always shown next to the name. The home box now sends
  names to this page.
- Reports are cached per owner for `approvals.cacheSeconds`; lookups are limited to `approvals.perMinutePerIp`.

## Consequences

- An owner with a very long approval history may need several explorer requests; the first answer can take a few
  seconds. The cache keeps repeat views cheap.
- When KawalLens is deployed, setting `kawal.lens` in `config/mainnet.json` switches the allowance read to one call
  without a code change.
- Rollback: remove the `approvals` deps in `server.ts` (the route then answers 404) and the nav link.
