import { collectFeed, rss } from './feed-xml.mjs';

export async function refreshSnapshots({ feeds, previous, publish, now = Date.now() }) {
  const snapshot = {};
  let failed = 0;
  const remote = feeds.filter(feed => /^https?:\/\//i.test(feed.url));
  const results = await Promise.allSettled(remote.map(collectFeed));
  for (const [index, feed] of remote.entries()) {
    const result = results[index];
    if (result.status === 'rejected') {
      failed++;
      if (previous[feed.path]) snapshot[feed.path] = previous[feed.path];
      continue;
    }
    const articles = result.value;
    const items = articles.map(({ title, url, published }) => ({
      title, link: url, ...(published === null ? {} : { pubDate: new Date(published).toUTCString() }),
    }));
    await publish(feed.path.slice(1), rss(feed.name, items, now));
    snapshot[feed.path] = articles;
  }
  if (remote.length && failed === remote.length) throw new Error('Could not refresh any external feeds.');
  return { snapshot, failed };
}
