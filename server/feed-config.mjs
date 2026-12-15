import { createHash } from 'node:crypto';
import { readReaderConfig } from './reader-config.mjs';

export const feedIdPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const dailyUrl = '/summaries/daily.xml';
export const dailyFeed = { name: '今日のおすすめ', url: dailyUrl, showDescription: true };
export const snapshotKey = 'private/feed-snapshot.json';

export async function loadFeeds(options) {
  const { feeds } = await readReaderConfig(options);
  return normalizeFeeds(feeds);
}

export function normalizeFeeds(feeds) {
  if (!Array.isArray(feeds)) throw new Error('Expected a feed configuration array.');
  const normalized = feeds.map(feed => {
    if (typeof feed?.name !== 'string' || typeof feed.url !== 'string') {
      throw new Error('Each feed requires a name and URL.');
    }
    const { id, name, url } = feed;
    const digestFilterDescription = feed.digestFilterDescription ?? '';
    if (typeof digestFilterDescription !== 'string') {
      throw new Error('feeds[].digestFilterDescription must be a string.');
    }
    const display = { name, digestFilterDescription: digestFilterDescription.trim() };
    if (/^https?:\/\//i.test(url)) {
      const key = id ?? createHash('sha256').update(url).digest('hex').slice(0, 24);
      if (typeof key !== 'string' || !feedIdPattern.test(key)) throw new Error('Invalid feed ID.');
      return { ...display, id: key, url, path: '/feeds/' + key + '.xml' };
    }
    const origin = 'https://reader.invalid';
    const local = new URL(url, origin);
    if (url.startsWith('//') || local.origin !== origin || local.pathname.startsWith('/private/')) {
      throw new Error('Feed URLs must use HTTP(S) or refer to a same-origin file.');
    }
    return { ...display, url: local.pathname + local.search, path: local.pathname + local.search };
  });
  if (new Set(normalized.map(feed => feed.path)).size !== normalized.length) {
    throw new Error('Feed IDs and local paths must be unique.');
  }
  return normalized;
}

export function publishedFeeds(feeds) {
  return feeds.map(({ name, path, digestFilterDescription }) => ({
    name,
    url: path,
    ...(digestFilterDescription ? { digestFilterDescription } : {}),
  }));
}
