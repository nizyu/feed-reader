import { build } from 'esbuild';

await build({
  entryPoints: ['server/snapshot-handler.mjs'], bundle: true, platform: 'node',
  format: 'esm', outfile: '.reader/feed-deploy/handler.mjs', target: 'node22',
  banner: { js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" },
});
