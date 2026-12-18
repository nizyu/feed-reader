import { join } from 'node:path';
import { recommendationsDirectory } from '../work-paths.mjs';
import { build } from 'esbuild';

await build({
  entryPoints: ['server/daily-handler.mjs'], bundle: true, platform: 'node',
  format: 'esm', outfile: join(recommendationsDirectory, 'handler.mjs'), target: 'node26',
  banner: { js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" },
});
