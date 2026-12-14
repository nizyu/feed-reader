import { build } from 'esbuild';

await build({
  entryPoints: ['server/daily-handler.mjs'], bundle: true, platform: 'node',
  format: 'esm', outfile: '.reader/deploy/handler.mjs', target: 'node22',
  banner: { js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" },
});
