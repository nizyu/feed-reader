import { join } from 'node:path';
import { dailyFile, dataDirectory } from '../work-paths.mjs';
import { readReaderConfig } from './reader-config.mjs';
import { snapshotKey } from './feed-config.mjs';
import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { generateRecommendations, resolveRecommendationsConfig } from './recommendations.mjs';

const snapshotPath = join(dataDirectory, snapshotKey);

try {
  const { recommendations } = await readReaderConfig();
  const config = resolveRecommendationsConfig(recommendations);
  const snapshot = await readFile(snapshotPath, 'utf8');
  const articles = Object.values(JSON.parse(snapshot)).flat();
  const client = new BedrockRuntimeClient({ region: config.region });
  const { xml, count } = await generateRecommendations({
    config, articles, converse: request => client.send(new ConverseCommand(request), {
      abortSignal: AbortSignal.timeout(150_000),
    }),
  });
  const temporary = `${dailyFile}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, xml);
    await rename(temporary, dailyFile);
  } finally {
    await rm(temporary, { force: true });
  }
  console.log(`Generated work/data/daily.xml (${count} recommendations).`);
} catch (error) {
  if (error.code === 'ENOENT' && error.path === snapshotPath) {
    console.error('Run npm run feeds:refresh before generating recommendations.');
  } else {
    console.error(`Recommendation generation failed: ${error.name}${error.$metadata ? '' : ' — ' + error.message}`);
  }
  process.exitCode = 1;
}
