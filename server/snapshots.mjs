import { collectFeed, rss } from './feed-xml.mjs';

export function isSnapshotKey(key) {
  return /^feeds\/[a-z0-9][a-z0-9-]{0,63}\.xml$/.test(key);
}

export async function refreshSnapshots({ feeds, previous, publish, extractors = new Map(), now = Date.now() }) {
  const snapshot = {};
  let failed = 0;
  const remote = feeds.filter(feed => /^https?:\/\//i.test(feed.url));
  const results = await Promise.allSettled(remote.map(feed => collectFeed(feed, extractors.get(feed.id))));
  for (const [index, feed] of remote.entries()) {
    const result = results[index];
    if (result.status === 'rejected') {
      failed++;
      console.warn('Feed refresh failed', { id: feed.id });
      if (previous[feed.path]) snapshot[feed.path] = previous[feed.path];
      continue;
    }
    const { articles, candidates } = result.value;
    const items = articles.map(({ title, url, published }) => ({
      title, link: url, ...(published === null ? {} : { pubDate: new Date(published).toUTCString() }),
    }));
    await publish(feed.path.slice(1), rss(feed.name, items, now));
    snapshot[feed.path] = candidates;
  }
  return { snapshot, failed };
}
