import { readFile } from 'node:fs/promises';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { parse } from 'yaml';

export const configUri = process.env.READER_CONFIG_URI ?? 'config.yaml';

function s3ConfigLocation(uri = configUri) {
  const match = /^s3:\/\/([a-z0-9.-]+)\/(.+)$/.exec(uri);
  if (!match) throw new Error('READER_CONFIG_URI must be an s3:// URI with a bucket and object key.');
  const [, Bucket, Key] = match;
  return { Bucket, Key };
}

export async function readReaderConfig({ uri = configUri, s3 } = {}) {
  let contents;
  if (uri.startsWith('s3://')) {
    const { Bucket, Key } = s3ConfigLocation(uri);
    const client = s3 ?? new S3Client();
    try {
      const { Body } = await client.send(new GetObjectCommand({ Bucket, Key }));
      contents = await Body.transformToString();
    } finally {
      if (!s3) client.destroy();
    }
  } else {
    if (uri.includes('://')) throw new Error('READER_CONFIG_URI must be a file path or an s3:// URI.');
    try {
      contents = await readFile(uri, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      throw new Error('Configuration file missing. Copy config.example.yaml to config.yaml or set READER_CONFIG_URI.');
    }
  }

  let config;
  try {
    config = parse(contents);
  } catch {
    throw new Error('Invalid configuration YAML or JSON.');
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('Configuration must be an object.');
  }
  return config;
}

export function requireOutputBucket(config) {
  if (typeof config.outputBucket !== 'string' || !config.outputBucket.trim()) {
    throw new Error('The Lambda configuration must include outputBucket.');
  }
  return config.outputBucket;
}

export function normalizeFeedCollection(value = {}) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('feedCollection must be an object.');
  }
  for (const key of ['maxPages', 'timeoutMs', 'maxResponseBytes', 'maxArticleAgeDays']) {
    if (value[key] !== undefined && (!Number.isSafeInteger(value[key]) || value[key] < 1)) {
      throw new Error(`feedCollection.${key} must be a positive integer.`);
    }
  }
  return value;
}
