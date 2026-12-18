import { FeedCollectionError } from './fetch-feed.mjs';
import { collectFeed, rss } from './feed-xml.mjs';

export function isSnapshotKey(key) {
  return /^feeds\/[a-z0-9][a-z0-9-]{0,63}\.xml$/.test(key);
}

export async function refreshSnapshots({ feeds, previous, publish, extractors = new Map(), now = Date.now(), feedCollection = {} }) {
  const snapshot = {};
  let failed = 0;
  let extractionFailed = 0;
  const remote = feeds.filter(feed => /^https?:\/\//i.test(feed.url));
  const results = await Promise.allSettled(remote.map(feed => collectFeed(feed, extractors.get(feed.id), feedCollection)));
  const oldest = now - (feedCollection.maxArticleAgeDays ?? Infinity) * 86_400_000;
  const withinAge = ({ published }) => published == null || published >= oldest;
  for (const [index, feed] of remote.entries()) {
    const result = results[index];
    let candidates;
    if (result.status === 'rejected') {
      failed++;
      const diagnostic = result.reason instanceof FeedCollectionError
        ? result.reason.diagnostic
        : { stage: 'collection', reason: 'unexpected-error' };
      console.warn('Feed retrieval or parsing failed', { id: feed.id, ...diagnostic });
    } else {
      const { articles } = result.value;
      candidates = result.value.candidates;
      if (candidates === undefined) {
        extractionFailed++;
        console.warn('Digest candidate extraction failed', { id: feed.id, ...result.value.extractionFailure });
      }
      const items = articles.filter(withinAge).map(({ title, url, published }) => ({
        title, link: url, ...(published === null ? {} : { pubDate: new Date(published).toUTCString() }),
      }));
      await publish(feed.path.slice(1), rss(feed.name, items, now));
    }
    const available = candidates ?? previous[feed.path];
    if (available) snapshot[feed.path] = available.filter(withinAge);
  }
  return { snapshot, failed, extractionFailed };
}
