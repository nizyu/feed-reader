import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { parse } from 'smol-toml';
import { validateConfig } from './recommendations.mjs';

const source = '.reader/recommendations.toml';
const directory = '.reader/deploy';
const contents = await readFile(source, 'utf8');
const config = parse(contents);
validateConfig(config);

await mkdir(directory, { recursive: true });
await build({
  entryPoints: ['server/daily-handler.mjs'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  outfile: `${directory}/handler.mjs`,
  banner: { js: "import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);" },
});
await copyFile('public/feeds.json', `${directory}/feeds.json`);
await writeFile(`${directory}/recommendations.toml`, contents, { mode: 0o600 });
await writeFile(`${directory}/model.json`, JSON.stringify({ modelId: config.modelId, region: config.region }));
