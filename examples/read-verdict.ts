// Read Kawal's latest verdict for a token straight from QIE Mainnet, without the Kawal API (Node 18+).
import { createPublicClient, http, type Address } from 'viem';
import { addresses, kawalAttestAbi, qieMainnet } from 'kawal-sdk/registry';

const token = process.argv[2] as Address; // a token on the board, e.g. 0xf0f1de70bed05adc4aa2eaed6a25c34aaeca58d5
const client = createPublicClient({ chain: qieMainnet, transport: http() });
const a = await client.readContract({ address: addresses.kawal.attest, abi: kawalAttestAbi, functionName: 'latest', args: [addresses.kawal.attester, token] });
// verdict 0 = never attested; 1 no problems found, 2 check before buying, 3 selling looks blocked or heavily taxed.
process.stdout.write(`verdict ${a.verdict} for the check at block ${a.atBlock}, report hash ${a.reportHash}\n`);
