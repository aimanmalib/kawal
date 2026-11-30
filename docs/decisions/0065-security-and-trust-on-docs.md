# The docs page says what the contracts enforce, what depends on the server and what Kawal keeps

- Status: accepted
- Date: 2026-11-30

## Context

`docs/SECURITY.md` answers each threat with the code and the test behind it, and the README lists the limits, but a
reader of the site saw neither: `/docs` covered how to use Guard, the SDK, the API and MCP, the contract addresses and
the limitations. Someone deciding whether to put Kawal in front of a wallet asks first what the contracts guarantee
on their own, what still depends on Kawal's server, and what that server keeps.

## Decision

- `/docs` gets a "Security and trust" section between the contract addresses and the limits, in three groups:
  enforced on chain, depends on Kawal's server, what Kawal keeps. The items are listed in `config/judge.json` `trust`
  and their text is in `config/i18n` (`web.docs.trustItem.<group>.<key>`), English and Malay.
- Every sentence restates `docs/SECURITY.md`, the README "How it works" and "Privacy" sections, or the SDK code; the
  section links to `docs/SECURITY.md` for the tests. The wait before a transaction goes on without a preview is read
  from the SDK's `DEFAULT_TIMEOUT_MS`, so the page cannot drift from the code.
- The attester wallet whose verdicts the site shows is listed with an explorer link, because `KawalAttest` is open
  and a reader has to choose which attester to trust.
- A separate documentation site was not built: it would be a second copy of the same facts to keep in step.

## Consequences

`e2e/docs.spec.ts` checks every item in both languages, the attester link, the link to `docs/SECURITY.md` and no
side scroll at 320 px. Removing the section is one entry in `SECTIONS` in `apps/web/src/pages/Docs.tsx`.
