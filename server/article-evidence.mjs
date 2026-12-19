import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stat } from 'node:fs/promises';
import { feedIdPattern } from './feed-config.mjs';
import { fetchFeed } from './fetch-feed.mjs';

export function snapshotArticles(snapshot) {
  return Object.entries(snapshot).flatMap(([path, articles]) => {
    const feedId = /^\/feeds\/([^/]+)\.xml$/.exec(path)?.[1];
    return articles.map(article => ({ ...article, feedId }));
  });
}

export async function withArticleEvidence(article, directory, record = () => {}) {
  if (!directory || !feedIdPattern.test(article.feedId ?? '')) {
    record('missing');
    return article;
  }
  try {
    const file = resolve(directory, article.feedId, 'body.mjs');
    const exists = await stat(file).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!exists) {
      record('missing');
      return article;
    }
    const { readBody } = await import(pathToFileURL(file).href);
    const body = await readBody(article.url, async url =>
      (await fetchFeed(url, { followRedirects: false, timeoutMs: 5000, maxResponseBytes: 500000 })).body.toString('utf8'));
    if (typeof body !== 'string' || !body.trim()) throw new Error('Missing article body');
    record('used');
    return { ...article, excerpt: body.trim().slice(0, 4000) };
  } catch {
    record('failed');
    return article;
  }
}
