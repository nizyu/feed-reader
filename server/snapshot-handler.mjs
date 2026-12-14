import { readFile } from 'node:fs/promises';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { snapshotKey } from './feed-config.mjs';
import { refreshSnapshots } from './snapshots.mjs';

const s3 = new S3Client();
const Bucket = process.env.FEED_BUCKET;

export async function handler() {
  const feeds = JSON.parse(await readFile(new URL('./feeds.json', import.meta.url), 'utf8'));
  const response = await s3.send(new GetObjectCommand({ Bucket, Key: snapshotKey }));
  const previous = JSON.parse(await response.Body.transformToString());
  const { snapshot, failed } = await refreshSnapshots({
    feeds, previous,
    publish: (Key, Body) => s3.send(new PutObjectCommand({
      Bucket, Key, Body, ContentType: 'application/rss+xml; charset=utf-8', CacheControl: 'no-cache',
    })),
  });
  await s3.send(new PutObjectCommand({
    Bucket, Key: snapshotKey, Body: JSON.stringify(snapshot), ContentType: 'application/json',
  }));
  console.log('Feed snapshots published', { failed });
}
