import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { dailyUrl } from './feed-config.mjs';
import { mergeDigestHistory } from './digest-history.mjs';

async function readSavedDigest(s3, location) {
  try {
    const { Body, ETag } = await s3.send(new GetObjectCommand(location));
    if (!ETag) throw new Error('Digest RSS is missing its S3 ETag.');
    return { previous: await Body.transformToString(), etag: ETag };
  } catch (error) {
    // S3 can return 403 for a missing key when this role cannot list the bucket.
    // The create-only condition also protects existing history if read access was actually denied.
    if (error.name !== 'NoSuchKey' && error.$metadata?.httpStatusCode !== 403) throw error;
    return {};
  }
}

export async function readDigestHistory(s3, Bucket) {
  const { previous } = await readSavedDigest(s3, { Bucket, Key: dailyUrl.slice(1) });
  return previous;
}

export async function publishDigestHistory(s3, Bucket, xml, historyDays) {
  const location = { Bucket, Key: dailyUrl.slice(1) };
  for (let attempt = 1; ; attempt++) {
    const { previous, etag } = await readSavedDigest(s3, location);
    const Body = mergeDigestHistory(previous, xml, historyDays);
    try {
      await s3.send(new PutObjectCommand({
        ...location,
        ...(etag ? { IfMatch: etag } : { IfNoneMatch: '*' }),
        Body,
        ContentType: 'application/rss+xml; charset=utf-8',
        CacheControl: 'max-age=0, s-maxage=600',
      }));
      return;
    } catch (error) {
      const status = error.$metadata?.httpStatusCode;
      const changed = status === 409 || status === 412 || (etag && status === 404);
      if (attempt >= 3 || !changed) throw error;
    }
  }
}
