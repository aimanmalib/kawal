# Narration

The demo video uses a synthetic voice, an AI clone of the author's own voice, reading the lines below. Each line starts
at the time shown. The same lines and start times are in `video/skrip.json` and `video/filem.json`, which the video build
reads. A participant who prefers their own voice can read the same lines over the same video; the subtitles stay the
same.

| Start | Line |
|---|---|
| 0:01.2 | On QIE mainnet, a wallet cannot show you what a transaction will do. Ask a public QIE endpoint for eth_simulateV1, and it answers: the method does not exist. So on QIE, you sign blind. |
| 0:19.0 | Kawal fixes that. Paste a transaction into the preview page. This one is an approval for QUSDC. Kawal runs it on a copy of mainnet at the latest block, and says in plain words what would happen. Two warnings: the approval is unlimited, and the spender is a wallet, not a contract. |
| 0:38.5 | Below them, a table lists what changes for the sender, asset by asset, at that block. |
| 0:50.3 | The guarded swap buys through the Kawal router, live on QIE mainnet. The preview shows the exact amount you get. A token that cannot be sold back is refused, and the router refuses it on chain too. Twenty of our own swaps settled exactly as previewed. |
| 1:08.3 | The token board checks QIEDEX tokens with a round trip on a fork: buy, transfer, sell, and the tax lost at each step. Every report shows the block it was measured at, and facts read from the contract, such as who holds the supply. |
| 1:28.8 | Approvals lists every allowance an address has given, and your own wallet can revoke one, previewed first. Watch sends alerts when an address grants a new approval, or when QIE prices drift from the oracle. Lending health shows how a change in the QIE price would move a QIELend position. |
| 1:51.3 | Developers get the same preview in a few lines: wrap the wallet provider with the Kawal SDK, and every request opens a preview first. AI agents call the same check through MCP, before they sign anything. |
| 2:05.5 | This is a real answer from the live MCP endpoint: the same two warnings, as data an agent can act on. |
| 2:15.3 | Every claim can be checked on the judge page in about five minutes. The numbers come from scripts in the repository, and the limits are written down. Kawal. Know before you sign. |
