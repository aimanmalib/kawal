# Kawal in five steps

Kawal shows what a transaction on QIE mainnet would do before you sign it, and checks a token before you buy it.
Open <https://kawal.sasateguh.com>. You need no account, and a wallet only for step 4.
Versi Bahasa Melayu: [GUIDE.ms.md](GUIDE.ms.md).

The pictures are the live site on a phone. They show the project's own demo wallet and test tokens, not anyone else's.

## 1. Paste what you are about to sign

On the home page, paste a token address, a wallet address, transaction data or a `.qie` name into the box and
press **Check**. If you have nothing to paste yet, pick one of the examples under the box.

<img src="guide/en-1-paste.webp" width="300" alt="The Kawal home page on a phone, with the box to paste an address, transaction data or name">

## 2. Read the preview

Kawal runs the transaction on a fresh copy of QIE mainnet at the latest block and tells you, in plain words, what you
would send, what you would get and what you would allow. Each warning has a level and the block it was read at.
Nothing is sent to the real chain. You can change any field and run it again.

<img src="guide/en-2-preview.webp" width="300" alt="A preview of a token approval, with its warning in plain words">

## 3. Check a token before you buy

Paste a token's address, or pick one from the **Tokens** board. Kawal buys a little, moves it to a second wallet
and sells it back, all on a copy of the chain, and reports what each step lost. The picture is Kawal's own test
token, labelled "test, do not buy": the trial could not complete, so the report warns that selling looks blocked.

<img src="guide/en-3-token.webp" width="300" alt="The token report for Kawal's test token, warning that selling looks blocked">

## 4. Swap through the guarded router

On **Swap**, connect your wallet, choose the token and how much QIE to spend, and ask for a quote. Kawal tries the
swap first and shows the least you will receive. When you sign, KawalRouter checks those limits again on chain: if
the token takes more tax, cannot be sold back, or the price is too far below the QIE Oracle, the whole swap is
refused, your QIE stays with you and only gas is spent. Without a wallet, **See a quote as the demo wallet** shows
the same answer, read only.

<img src="guide/en-4-swap.webp" width="300" alt="A guarded swap quote showing what will arrive and the limits the router enforces">

## 5. Check what you have already allowed

Open **Approvals** and paste your wallet address. Kawal lists every token and collection your wallet still lets
another address spend, read from the chain now. Revoking one is a transaction your own wallet signs, and Kawal
previews it first. To be told when an address gives a new approval, use **Watch**.

<img src="guide/en-5-approvals.webp" width="300" alt="The approvals a wallet has given, with the spender of each">

## Next

- Building a wallet or a dApp: the HTTP API, the SDK and the MCP server are on the site's **Developers** page.
- Judging the project: **For judges** on the site, four ways in.
- What Kawal does not do yet: [Limitations in the README](../README.md#limitations).
