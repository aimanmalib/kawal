// A bot or backend that checks a token and previews a buy before doing anything with it (Node 18+).
import { createKawal } from 'kawal-sdk';

const kawal = createKawal({ lang: 'en' });
const token = process.argv[2] ?? '';

const report = await kawal.checkToken(token);
if (report.verdict === 3) throw new Error(`selling ${token} failed or is taxed heavily at block ${report.block}`);

const quote = await kawal.quoteGuardedSwap({ from: process.argv[3] ?? '', tokenOut: token, amountIn: 10n ** 18n });
for (const w of quote.preview.warnings) process.stdout.write(`${w.level}: ${w.title} (${w.detail})\n`);
// quote.tx is a KawalRouter call whose limits enforce what the preview showed; sign it with your own wallet.
process.stdout.write(`${JSON.stringify(quote.tx)}\n`);
