import { readFile } from 'node:fs/promises';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { parse } from 'smol-toml';
import { generateRecommendations } from './recommendations.mjs';

const s3 = new S3Client();
const configFile = new URL('./recommendations.toml', import.meta.url);
const feedsFile = new URL('./feeds.json', import.meta.url);

export async function handler() {
  const config = parse(await readFile(configFile, 'utf8'));
  const feeds = JSON.parse(await readFile(feedsFile, 'utf8'));
  const bedrock = new BedrockRuntimeClient({ region: config.region });
  try {
    const { xml, count, failedFeeds } = await generateRecommendations({
      config, feeds, converse: request => bedrock.send(new ConverseCommand(request), {
        abortSignal: AbortSignal.timeout(150_000),
      }),
    });
    await s3.send(new PutObjectCommand({
      Bucket: process.env.RECOMMENDATIONS_BUCKET,
      Key: process.env.RECOMMENDATIONS_KEY,
      Body: xml,
      ContentType: 'application/rss+xml; charset=utf-8',
      CacheControl: 'no-cache',
    }));
    console.log('RSS published', { count, failedFeeds });
  } catch (error) {
    console.error('RSS generation or publication failed', {
      name: error.name,
      status: error.$metadata?.httpStatusCode,
      requestId: error.$metadata?.requestId,
    });
    throw new Error('Daily recommendation job failed');
  } finally {
    bedrock.destroy();
  }
}
