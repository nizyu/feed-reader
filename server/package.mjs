import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { loadFeeds, publishedFeeds } from './feed-config.mjs';

const feeds = await loadFeeds();
const directory = '.reader/feed-deploy';
await mkdir(directory, { recursive: true });
await build({
  entryPoints: ['server/snapshot-handler.mjs'], bundle: true, platform: 'node',
  format: 'esm', outfile: directory + '/handler.mjs', target: 'node22',
  banner: { js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" },
});
await writeFile(directory + '/feeds.json', JSON.stringify(feeds), { mode: 0o600 });
await writeFile('dist/feeds.json', JSON.stringify(publishedFeeds(feeds)));
