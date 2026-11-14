# 0005. Warning rules R01–R16

- Status: accepted
- Date: 2026-11-15

## Context

PRD 4.5 fixes sixteen warning rules, their default levels and the requirement that ids, levels, thresholds and
English/Malay text live in config. It does not say how each "when" is measured inside a single preview, what
counts as a recipient, how a pool is valued, or how text reaches the caller.

## Decision

- **Pure evaluation over facts.** `apps/api/src/rules/evaluate.ts` turns a preview plus facts into warnings and
  reads nothing itself. `facts.ts` reads the extra facts from the fork at block N (state before the transaction)
  and from the explorer. A fact that cannot be read is left empty and never raises a warning: an unknown
  verification state, creation time or pool does not count as bad.
- **Warnings carry no text in the engine.** Each warning is `{ id, level, subject, params }`; the HTTP layer adds
  `title`, `detail` and `levelLabel` from `config/i18n/<lang>.json` (`rules.<id>.*`, `levels.*`) for the caller's
  language. Cached previews stay language-neutral.
- **Config.** `config/rules.json` holds levels and thresholds (basis points for percentages). The loader rejects a
  missing or extra id, an unknown level, and a rule without English text.
- **Measurements chosen where the PRD is silent:**
  - R01: "unlimited" = amount ≥ 2^255 (`unlimitedMin`); escalated when R02 or R04 holds for the same approval.
  - R04 and R11 fire only when the explorer says "not verified"; an unreachable explorer gives no warning.
  - R05: recipients are addresses that receive QIE from the call tree or tokens from the sender's Transfer logs;
    "new" = nonce 0, no code and zero QIE balance at block N.
  - R06: creation time = timestamp of the contract's creation transaction from the explorer
    (`/addresses/<a>` → `/transactions/<hash>`), cached without expiry once known.
  - R07: the largest of three readings — balance change against Transfer logs; a payer (usually a pool) that
    also sent the same token elsewhere in the transaction; the sender paying more than one address on a direct
    token call or a QIEDEX router call. Paying several addresses through any other contract is not a tax.
  - R08: only when every leg has an oracle or stable price (QIE from the QIE Oracle feed); a leg priced from a
    pool is skipped, because a pool cannot be checked against itself. Gap = (value out − value in) / value out.
  - R09: the QIE feed is older than `maxAgeSeconds` and the preview priced something.
  - R11: requires a successful preview (a revert sends nothing).
  - R13: owner-power functions are listed by signature in config; a token is flagged when its runtime code holds
    a `PUSH4` of one of their selectors and `owner()` is a non-zero address.
  - R14: either EIP-1967 slot (implementation or beacon) is non-zero at block N.
  - R15: pool value = 2 × the quote reserve of the token's WQIE pool, else of its stable pool converted to QIE at
    the oracle price; no pool counts as zero.
  - R12 (token check, PRD 4.6) and R16 (signing in the `/swap` flow) take their facts from the caller; a plain
    `POST /v1/simulate` never raises them.
- Warnings are ordered danger → caution → info, then by id.

## Consequences

- Retuning a level or threshold is a config change. Adding a 17th rule needs a schema change on purpose.
- The recorded swap at the fixture block raises R08 (pool price below the oracle value) and R11 (the QIEDEX
  router source is not verified on the explorer). Both are facts of that block, not test assumptions.

## Rollback

Set a rule's level to `info` in `config/rules.json`, or revert this change; the preview shape keeps `warnings: []`.
