import { DeleteObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { normalizeFeeds, snapshotKey } from './feed-config.mjs';
import { isSnapshotKey, refreshSnapshots } from './snapshots.mjs';
import { normalizeFeedCollection, readReaderConfig, requireOutputBucket } from './reader-config.mjs';
import { readS3Json } from './s3-json.mjs';

const s3 = new S3Client();

async function removeObsoleteSnapshots(Bucket, feeds) {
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

export async function collectSnapshots(extractors) {
  const config = await readReaderConfig({ s3 });
  const Bucket = requireOutputBucket(config);
  const feeds = normalizeFeeds(config.feeds);
  const previous = await readS3Json(s3, Bucket, snapshotKey);
  const { snapshot, failed, extractionFailed } = await refreshSnapshots({
    feeds, previous, extractors,
    feedCollection: normalizeFeedCollection(config.feedCollection),
    publish: (Key, Body) => s3.send(new PutObjectCommand({
      Bucket, Key, Body, ContentType: 'application/rss+xml; charset=utf-8', CacheControl: 'max-age=0, s-maxage=300',
    })),
  });
  await removeObsoleteSnapshots(Bucket, feeds);
  await s3.send(new PutObjectCommand({
    Bucket, Key: snapshotKey, Body: JSON.stringify(snapshot), ContentType: 'application/json',
  }));
  console.log('Feed snapshots published', { failed, extractionFailed });
  const externalCount = feeds.filter(feed => /^https?:\/\//i.test(feed.url)).length;
  if (externalCount && failed === externalCount) throw new Error('Could not refresh any external feeds.');
}
