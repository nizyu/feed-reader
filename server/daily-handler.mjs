import { fileURLToPath } from 'node:url';
import { snapshotArticles } from './article-evidence.mjs';
import { sendRecommendationRequest } from './bedrock-recommendations.mjs';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { S3Client } from '@aws-sdk/client-s3';
import { snapshotKey } from './feed-config.mjs';
import { readReaderConfig, requireOutputBucket } from './reader-config.mjs';
import { readS3Json } from './s3-json.mjs';
import { BedrockOutputError, createDigestDiagnostics, generateRecommendations, resolveRecommendationsConfig } from './recommendations.mjs';
import { publishDigestHistory, readDigestHistory } from './digest-s3.mjs';

const s3 = new S3Client();

export async function handler() {
  const settings = await readReaderConfig({ s3 });
  const Bucket = requireOutputBucket(settings);
  const config = resolveRecommendationsConfig(settings.recommendations);
  const bedrock = new BedrockRuntimeClient({ region: config.region });
  const diagnostics = createDigestDiagnostics();
  const started = performance.now();
  const logContext = { modelId: config.modelId, region: config.region };
  try {
    const snapshot = await readS3Json(s3, Bucket, snapshotKey);
    const articles = snapshotArticles(snapshot);
    const previousXml = await readDigestHistory(s3, Bucket);
    const { xml, count } = await generateRecommendations({
      config, articles, previousXml, diagnostics, bodyDirectory: fileURLToPath(new URL('./body-loaders/', import.meta.url)),
      infer: request => sendRecommendationRequest(bedrock, request, config.timeoutMs),
    });
    await publishDigestHistory(s3, Bucket, xml, config.historyDays);
    console.log('RSS published', JSON.stringify({ count, ...logContext, elapsedMs: Math.round(performance.now() - started), ...diagnostics }));
  } catch (error) {
    console.error('RSS generation or publication failed', {
      name: error.name,
      ...logContext,
      elapsedMs: Math.round(performance.now() - started),
      diagnostics,
      ...(error instanceof BedrockOutputError ? { detail: error.message } : {}),
      status: error.$metadata?.httpStatusCode,
      requestId: error.$metadata?.requestId,
    });
    throw new Error('Daily recommendation job failed');
  } finally {
    bedrock.destroy();
  }
}
