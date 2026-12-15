import { join } from 'node:path';
import { collectorDirectory } from '../work-paths.mjs';
import { build } from 'esbuild';
import { listExtractors } from './feed-extractors.mjs';

const extractors = await listExtractors();
const imports = extractors.map(({ file }, index) =>
  `import { extract as extract${index} } from ${JSON.stringify(file)};`);
const registry = extractors.map(({ id }, index) => `[${JSON.stringify(id)}, extract${index}]`);

await build({
  stdin: {
    contents: [
      "import { collectSnapshots } from './server/snapshot-handler.mjs';",
      ...imports,
      `const extractors = new Map([${registry.join(', ')}]);`,
      'export const handler = () => collectSnapshots(extractors);',
    ].join('\n'),
    sourcefile: 'feed-collector-entry.mjs',
    resolveDir: process.cwd(),
  },
  bundle: true, platform: 'node',
  format: 'esm', outfile: join(collectorDirectory, 'handler.mjs'), target: 'node22',
  banner: { js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" },
});
