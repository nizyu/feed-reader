import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { dailyUrl, snapshotKey } from './feed-config.mjs';
import { readReaderConfig, requireOutputBucket } from './reader-config.mjs';
import { readS3Json } from './s3-json.mjs';
import { BedrockOutputError, generateRecommendations, resolveRecommendationsConfig } from './recommendations.mjs';

const s3 = new S3Client();

export async function handler() {
  const settings = await readReaderConfig({ s3 });
  const Bucket = requireOutputBucket(settings);
  const config = resolveRecommendationsConfig(settings.recommendations);
  const bedrock = new BedrockRuntimeClient({ region: config.region });
  try {
    const snapshot = await readS3Json(s3, Bucket, snapshotKey);
    const articles = Object.values(snapshot).flat();
    const { xml, count } = await generateRecommendations({
      config, articles, converse: request => bedrock.send(new ConverseCommand(request), {
        abortSignal: AbortSignal.timeout(150_000),
      }),
    });
    await s3.send(new PutObjectCommand({
      Bucket,
      Key: dailyUrl.slice(1),
      Body: xml,
      ContentType: 'application/rss+xml; charset=utf-8',
      CacheControl: 'no-cache',
    }));
    console.log('RSS published', { count });
  } catch (error) {
    console.error('RSS generation or publication failed', {
      name: error.name,
      ...(error instanceof BedrockOutputError ? { detail: error.message } : {}),
      status: error.$metadata?.httpStatusCode,
      requestId: error.$metadata?.requestId,
    });
    throw new Error('Daily recommendation job failed');
  } finally {
    bedrock.destroy();
  }
}
