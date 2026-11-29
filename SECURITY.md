# Security policy

Kawal reads transactions that people are about to sign, so a security problem in it matters more than most bugs.

## How to tell us about a problem

Please do not open a public issue. Email hello@sasateguh.com with "Kawal security" in the subject. Include the page
or API call, the transaction or token address, and the block number if you have one. One person runs Kawal and reads
every report.

## What is covered

- The web app and API running at https://kawal.sasateguh.com.
- The contracts listed in [`config/mainnet.json`](config/mainnet.json) (`kawal`), deployed on QIE mainnet with their
  source verified on the explorer.

The contracts have no owner and cannot be changed after deployment. A bug in a contract means a new contract and a
settings switch that hides the affected page, never a fix in place. A fix to the web service goes out as soon as its
test passes.

## What has been checked

[`docs/SECURITY.md`](docs/SECURITY.md) lists each threat considered during the build, the answer in the code and the
test that checks it. It is a written self-review, not an external audit.
