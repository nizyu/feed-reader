import { snapshotArticles } from './article-evidence.mjs';
import { sendRecommendationRequest } from './bedrock-recommendations.mjs';
import { join } from 'node:path';
import { dailyFile, dataDirectory, bodyLoadersDirectory } from '../work-paths.mjs';
import { readReaderConfig } from './reader-config.mjs';
import { snapshotKey } from './feed-config.mjs';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { generateRecommendations, resolveRecommendationsConfig } from './recommendations.mjs';
import { mergeDigestHistory } from './digest-history.mjs';

const snapshotPath = join(dataDirectory, snapshotKey);
const readPreviousDigest = () => readFile(dailyFile, 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
});
let operation = 'read configuration';
let client;

try {
  const { recommendations } = await readReaderConfig();
  const config = resolveRecommendationsConfig(recommendations);
  operation = 'read feed snapshots';
  const snapshot = await readFile(snapshotPath, 'utf8');
  const articles = snapshotArticles(JSON.parse(snapshot));
  operation = 'read digest history';
  const previousXml = await readPreviousDigest();
  operation = `call Bedrock (${config.modelId}, ${config.region})`;
  client = new BedrockRuntimeClient({ region: config.region });
  const { xml, count } = await generateRecommendations({
    config, articles, previousXml, bodyDirectory: process.env.FEED_BODY_LOADERS_DIR ?? bodyLoadersDirectory,
    infer: request => sendRecommendationRequest(client, request, config.timeoutMs),
  });
  operation = 'write digest';
  const lock = dailyFile + '.lock';
  const temporary = `${dailyFile}.${randomUUID()}.tmp`;
  await mkdir(lock);
  try {
    const previous = await readPreviousDigest();
    await writeFile(temporary, mergeDigestHistory(previous, xml, config.historyDays));
    await rename(temporary, dailyFile);
  } finally {
    try {
      await rm(temporary, { force: true });
    } finally {
      await rmdir(lock);
    }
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
