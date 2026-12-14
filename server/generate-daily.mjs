import { parse } from 'smol-toml';
import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { generateRecommendations, validateConfig } from './recommendations.mjs';

try {
  const config = parse(await readFile('.reader/recommendations.toml', 'utf8'));
  validateConfig(config);
  const feeds = JSON.parse(await readFile('public/feeds.json', 'utf8'));
  const client = new BedrockRuntimeClient({ region: config.region });
  const { xml, count, failedFeeds } = await generateRecommendations({
    config, feeds, converse: request => client.send(new ConverseCommand(request), {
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
  console.log(`Generated .reader/daily.xml (${count} recommendations, ${failedFeeds} feeds unavailable).`);
} catch (error) {
  console.error(error.code === 'ENOENT'
    ? 'Copy recommendations.example.toml to .reader/recommendations.toml and edit it first.'
    : `Recommendation generation failed: ${error.name}${error.$metadata ? '' : ' — ' + error.message}`);
  process.exitCode = 1;
}
