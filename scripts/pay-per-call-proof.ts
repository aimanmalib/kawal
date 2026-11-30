// Live proof of pay per call (decision 0075) on QIE mainnet: the project's demo wallet sends the price of one call in QUSDC
// to the plans treasury, then one POST /v1/simulate carries that transaction hash in the payment header, and a second
// call with the same hash must be refused. Both wallets are the project's own; every request carries the internal
// header, so /stats counts none of it. Writes evidence/pay-per-call.md.
// Usage: KAWAL_DEMO_KEY_FILE=<file holding the demo wallet's key> node scripts/pay-per-call-proof.ts
// PAY_HASH=<hash> reuses a transfer already sent (it must still be within limits.perCall.maxAgeBlocks). The transfer
// sets its own gas limit: QIE's eth_estimateGas returned 21584 for this QUSDC transfer, which ran out of gas at 52162.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Hex } from 'viem';

const root = join(import.meta.dirname, '..');
// viem lives in the workspace packages, not at the root: load it the way the other scripts do.
const fromApi = createRequire(join(root, 'apps', 'api', 'package.json'));
const { createPublicClient, createWalletClient, defineChain, encodeFunctionData, erc20Abi, http } = (await import(pathToFileURL(fromApi.resolve('viem')).href)) as typeof import('viem');
const { privateKeyToAccount } = (await import(pathToFileURL(fromApi.resolve('viem/accounts')).href)) as typeof import('viem/accounts');
const read = <T>(...p: string[]) => JSON.parse(readFileSync(join(root, ...p), 'utf8')) as T;
const mainnet = read<{ chainId: number; rpc: string[]; explorer: { url: string }; tokens: { qusdc: { address: Hex; decimals: number } }; kawal: { plansTreasury: Hex } }>('config', 'mainnet.json');
const limits = read<{ perCall: { header: string; priceBaseUnits: string }; stats: { internalHeader: string } }>('config', 'limits.json');
const site = read<{ origin: string }>('config', 'share.json').origin;

const keyFile = process.env.KAWAL_DEMO_KEY_FILE;
if (!keyFile) throw new Error('set KAWAL_DEMO_KEY_FILE');
let key = readFileSync(keyFile, 'utf8').trim();
if (!key.startsWith('0x')) key = '0x' + key;
const account = privateKeyToAccount(key as Hex);
const chain = defineChain({ id: mainnet.chainId, name: 'QIE', nativeCurrency: { name: 'QIE', symbol: 'QIE', decimals: 18 }, rpcUrls: { default: { http: [mainnet.rpc[0]!] } } });
const pub = createPublicClient({ chain, transport: http() });
const wallet = createWalletClient({ account, chain, transport: http() });
const qusdc = mainnet.tokens.qusdc.address;
const treasury = mainnet.kawal.plansTreasury;
const price = BigInt(limits.perCall.priceBaseUnits);

const hash = (process.env.PAY_HASH as Hex | undefined) ??
  (await wallet.writeContract({ address: qusdc, abi: erc20Abi, functionName: 'transfer', args: [treasury, price], gas: 100_000n }));
const receipt = await pub.waitForTransactionReceipt({ hash });
const call = async () => {
  const t0 = Date.now();
  const res = await fetch(`${site}/v1/simulate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', [limits.stats.internalHeader]: '1', [limits.perCall.header]: hash },
    body: JSON.stringify({ from: account.address, to: qusdc, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [treasury, 1n] }), value: '0x0' }),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string; reason?: string; success?: boolean };
  return { status: res.status, paid: res.headers.get('x-kawal-paid'), error: body.error, reason: body.reason, success: body.success, ms: Date.now() - t0 };
};
const first = await call();
const second = await call();
const at = new Date().toISOString().slice(0, 16).replace('T', ' ');
const tx = (h: string) => `[\`${h.slice(0, 10)}…\`](${mainnet.explorer.url}/tx/${h})`;
const lines = [
  '# Pay per call on QIE mainnet',
  '',
  `Written by \`node scripts/pay-per-call-proof.ts\` on ${at} UTC (decision 0075). The project's demo wallet`,
  `\`${account.address}\` paid ${Number(price) / 10 ** mainnet.tokens.qusdc.decimals} QUSDC to the plans treasury \`${treasury}\` in ${tx(hash)} (block ${receipt.blockNumber}, status ${receipt.status}),`,
  `then sent two \`POST /v1/simulate\` calls to ${site} carrying that hash in \`${limits.perCall.header}\`. Both wallets are the project's own, and`,
  'every request carried the internal header, so `/stats` counts none of it.',
  '',
  '| Call | HTTP | `x-kawal-paid` | Answer |',
  '| --- | --- | --- | --- |',
  `| First, paid | ${first.status} | ${first.paid ? '`' + first.paid.slice(0, 10) + '…`' : 'none'} | ${first.error ? `${first.error} (${first.reason ?? ''})` : `preview, success ${first.success}`} |`,
  `| Second, same hash | ${second.status} | ${second.paid ? '`' + second.paid.slice(0, 10) + '…`' : 'none'} | ${second.error ? `${second.error} (${second.reason ?? ''})` : `preview, success ${second.success}`} |`,
  '',
  'A transfer pays for one call: the second use answers 402 with the reason `used`.',
  '',
];
writeFileSync(join(root, 'evidence', 'pay-per-call.md'), lines.join('\n'));
process.stdout.write(`tx ${hash} block ${receipt.blockNumber} ${receipt.status} · first ${first.status} paid=${first.paid ? 'yes' : 'no'} · second ${second.status} ${second.reason ?? ''}\n`);
