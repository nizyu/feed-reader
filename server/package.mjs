import { build } from 'esbuild';
import { copyFile, writeFile } from 'node:fs/promises';

await build({ entryPoints: ['server/start.mjs'], bundle: true, platform: 'node',
  format: 'esm', outfile: 'api-dist/server.mjs', target: 'node22',
  banner: { js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" } });
await copyFile('public/feeds.json', 'api-dist/feeds.json');
await writeFile('api-dist/run.sh', '#!/bin/sh\nexec node server.mjs\n', { mode: 0o755 });
