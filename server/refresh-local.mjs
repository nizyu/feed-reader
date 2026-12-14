import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { loadFeeds, snapshotKey } from './feed-config.mjs';
import { refreshSnapshots } from './snapshots.mjs';

const directory = '.reader/cache';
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
const { snapshot, failed } = await refreshSnapshots({ feeds: await loadFeeds(), previous, publish });
await publish(snapshotKey, JSON.stringify(snapshot));
console.log('Feed snapshots published', { failed });
