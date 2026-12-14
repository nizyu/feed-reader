import { readFile } from 'node:fs/promises';
import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { snapshotKey } from './feed-config.mjs';
import { parse } from 'smol-toml';
import { generateRecommendations } from './recommendations.mjs';

const s3 = new S3Client();
const configFile = new URL('./recommendations.toml', import.meta.url);

export async function handler() {
  const config = parse(await readFile(configFile, 'utf8'));
  const bedrock = new BedrockRuntimeClient({ region: config.region });
  try {
    const snapshot = await s3.send(new GetObjectCommand({ Bucket: process.env.RECOMMENDATIONS_BUCKET, Key: snapshotKey }));
    const articles = Object.values(JSON.parse(await snapshot.Body.transformToString())).flat();
    const { xml, count } = await generateRecommendations({
      config, articles, converse: request => bedrock.send(new ConverseCommand(request), {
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
    console.log('RSS published', { count });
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
