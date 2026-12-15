import { join } from 'node:path';
import { dailyFile, dataDirectory } from '../work-paths.mjs';
import { readReaderConfig } from './reader-config.mjs';
import { snapshotKey } from './feed-config.mjs';
import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { generateRecommendations, resolveRecommendationsConfig } from './recommendations.mjs';

const snapshotPath = join(dataDirectory, snapshotKey);
let operation = 'read configuration';
let client;

try {
  const { recommendations } = await readReaderConfig();
  const config = resolveRecommendationsConfig(recommendations);
  operation = 'read feed snapshots';
  const snapshot = await readFile(snapshotPath, 'utf8');
  const articles = Object.values(JSON.parse(snapshot)).flat();
  operation = `call Bedrock Converse (${config.modelId}, ${config.region})`;
  client = new BedrockRuntimeClient({ region: config.region });
  const { xml, count } = await generateRecommendations({
    config, articles, converse: request => client.send(new ConverseCommand(request), {
      abortSignal: AbortSignal.timeout(150_000),
    }),
  });
  operation = 'write digest';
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
    const accessDenied = error.name === 'AccessDenied' || error.name === 'AccessDeniedException';
    const detail = (!error.$metadata || accessDenied) && error.message ? ` — ${error.message}` : '';
    const requestId = error.$metadata?.requestId;
    const request = requestId ? ` (AWS request ID: ${requestId})` : '';
    console.error(`Recommendation generation failed while attempting to ${operation}: ${error.name}${detail}${request}`);
  }
  process.exitCode = 1;
} finally {
  client?.destroy();
}
