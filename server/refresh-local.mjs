import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dataDirectory as directory } from '../work-paths.mjs';
import { randomUUID } from 'node:crypto';
import { normalizeFeeds, snapshotKey } from './feed-config.mjs';
import { isSnapshotKey, refreshSnapshots } from './snapshots.mjs';
import { normalizeFeedCollection, readReaderConfig } from './reader-config.mjs';
import { loadExtractors } from './feed-extractors.mjs';

await Promise.all(['feeds', 'private'].map(path => mkdir(directory + '/' + path, { recursive: true })));
let previous = {};
try {
  previous = JSON.parse(await readFile(directory + '/' + snapshotKey, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
async function publish(key, contents) {
  const path = directory + '/' + key;
  const temporary = path + '.' + randomUUID();
  await writeFile(temporary, contents);
  await rename(temporary, path);
}
const config = await readReaderConfig();
const feeds = normalizeFeeds(config.feeds);
const extractors = await loadExtractors();
const { snapshot, failed, extractionFailed } = await refreshSnapshots({ feeds, previous, publish, extractors,
  feedCollection: normalizeFeedCollection(config.feedCollection),
});
const active = new Set(feeds.map(feed => feed.path.slice(1)));
for (const file of await readdir(directory + '/feeds')) {
  const key = 'feeds/' + file;
  if (isSnapshotKey(key) && !active.has(key)) await rm(directory + '/' + key);
}
await publish(snapshotKey, JSON.stringify(snapshot));
console.log('Feed snapshots published', { failed, extractionFailed });
