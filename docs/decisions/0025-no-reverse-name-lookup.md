# 0025 — No reverse `.qie` name lookup

Date: 2026-11-17. Status: accepted.

## Context

The scope table lists a reverse lookup (address to `.qie` name) as an optional module. Kawal reads the name
registry with three read functions only: owner of a name, number of names an address holds, and the token id at
an index of that list. Names are for display; no rule depends on them and the full address is always shown.

## Decision

The module is not built. The three functions answer "who owns this name" and "which token ids does this address
hold", but a token id is not the name, and the registry has no read function that returns a name for an id or an
address. Getting the text of a name would mean reading other contracts or their history, which is outside the
read-only set Kawal uses for names.

## Consequences

- Pages keep showing a name only where the visitor typed it (`name.qie` in the home box, approvals, lending and
  watch). An address entered directly is shown as an address.
- If the registry later offers a read function that returns a name, the module can be added on top of the
  existing `names` config without other changes.
