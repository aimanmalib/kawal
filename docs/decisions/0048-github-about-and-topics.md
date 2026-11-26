# GitHub About, homepage and topics set while the repository is private

- Status: accepted
- Date: 2026-11-26

## Context

The repository page is the first thing a judge opens. Its About box was empty: no description, no homepage link and no
topics. The check that runs before a repository is opened to the public refuses one whose description is empty, so
leaving these fields for the day the repository becomes public would block that step on the last day.

Description, homepage and topics are repository settings, not files. They can be written while the repository is
private and they do not change who can see it.

## Decision

Set them now, without touching visibility:

- Description: `Know what a transaction will do before you sign it on QIE.` (12 words, the same sentence the site and
  the pitch use to say what Kawal does).
- Homepage: `https://kawal.sasateguh.com`.
- Topics: `transaction-simulation`, `wallet-security`, `solidity`, `foundry`, `mcp`, `typescript`. Each is a word
  people already use to find this kind of tool on GitHub and each names something Kawal really contains. `qie` and
  `token-approvals` were left out: almost no repository uses them, so nobody searches by them yet.

The repository stays private. Making it public is a separate step taken by the owner.

## Consequences

- The About box is filled before the public check runs, so that check no longer stops on an empty description.
- These settings live on GitHub, not in the tree. This record is the only place in the repository that names them;
  if they change, update this file.
