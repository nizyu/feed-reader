import { snapshotKey } from './feed-config.mjs';
import { parse } from 'smol-toml';
import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { generateRecommendations, validateConfig } from './recommendations.mjs';

try {
  const config = parse(await readFile('.reader/recommendations.toml', 'utf8'));
  validateConfig(config);
  const snapshot = await readFile('.reader/cache/' + snapshotKey, 'utf8');
  const articles = Object.values(JSON.parse(snapshot)).flat();
  const client = new BedrockRuntimeClient({ region: config.region });
  const { xml, count } = await generateRecommendations({
    config, articles, converse: request => client.send(new ConverseCommand(request), {
      abortSignal: AbortSignal.timeout(150_000),
    }),
  });
  const temporary = `.reader/daily-${randomUUID()}.xml`;
  try {
    await writeFile(temporary, xml);
    await rename(temporary, '.reader/daily.xml');
  } finally {
    await rm(temporary, { force: true });
  }
  console.log(`Generated .reader/daily.xml (${count} recommendations).`);
} catch (error) {
  console.error(error.code === 'ENOENT'
    ? 'Copy recommendations.example.toml to .reader/recommendations.toml and edit it, then run npm run feeds:refresh.'
    : `Recommendation generation failed: ${error.name}${error.$metadata ? '' : ' — ' + error.message}`);
  process.exitCode = 1;
}
