// Entry of the `kawal` command (package.json "bin"): scripts/build.mjs bundles it into dist/bin/kawal.js with a
// shebang. The parsing, the requests and the output live in cli.ts.
import { run } from './cli.js';

run(process.argv.slice(2), {
  out: (text) => process.stdout.write(text + '\n'),
  err: (text) => process.stderr.write(text + '\n'),
}).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  },
);
