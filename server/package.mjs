import { join } from 'node:path';
import { collectorDirectory } from '../work-paths.mjs';
import { build } from 'esbuild';

await build({
  entryPoints: ['server/collector-entry.mjs'],
  bundle: true, platform: 'node',
  format: 'esm', outfile: join(collectorDirectory, 'handler.mjs'), target: 'node22',
  banner: { js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" },
});
