import { DeleteObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { snapshotKey } from './feed-config.mjs';
import { isSnapshotKey, refreshSnapshots } from './snapshots.mjs';
import { readS3Json } from './s3-json.mjs';

const s3 = new S3Client();
const Bucket = process.env.FEED_BUCKET;

async function removeObsoleteSnapshots(feeds) {
  const active = new Set(feeds.map(feed => feed.path.slice(1)));
  let ContinuationToken;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket, Prefix: 'feeds/', ContinuationToken }));
    for (const { Key } of page.Contents ?? []) {
      if (Key && isSnapshotKey(Key) && !active.has(Key)) {
        await s3.send(new DeleteObjectCommand({ Bucket, Key }));
      }
    }
    ContinuationToken = page.NextContinuationToken;
  } while (ContinuationToken);
}

export async function handler() {
  const feeds = await readS3Json(s3, Bucket, process.env.FEED_CONFIG_KEY);
  const previous = await readS3Json(s3, Bucket, snapshotKey);
  const { snapshot, failed } = await refreshSnapshots({
    feeds, previous,
    publish: (Key, Body) => s3.send(new PutObjectCommand({
      Bucket, Key, Body, ContentType: 'application/rss+xml; charset=utf-8', CacheControl: 'no-cache',
    })),
  });
  await removeObsoleteSnapshots(feeds);
  await s3.send(new PutObjectCommand({
    Bucket, Key: snapshotKey, Body: JSON.stringify(snapshot), ContentType: 'application/json',
  }));
  console.log('Feed snapshots published', { failed });
  if (feeds.length && failed === feeds.length) throw new Error('Could not refresh any external feeds.');
}
