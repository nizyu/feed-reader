import { snapshotKey } from './feed-config.mjs';
import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { generateRecommendations, validateConfig } from './recommendations.mjs';

const configPath = '.reader/recommendations.json';
const snapshotPath = '.reader/cache/' + snapshotKey;

try {
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  validateConfig(config);
  const snapshot = await readFile(snapshotPath, 'utf8');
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
  if (error.code === 'ENOENT' && error.path === configPath) {
    console.error('Create .reader/recommendations.json using the example in README.md.');
  } else if (error.code === 'ENOENT' && error.path === snapshotPath) {
    console.error('Run npm run feeds:refresh before generating recommendations.');
  } else {
    console.error(`Recommendation generation failed: ${error.name}${error.$metadata ? '' : ' — ' + error.message}`);
  }
  process.exitCode = 1;
}
