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

export async function withArticleEvidence(article, directory) {
  if (!directory || !feedIdPattern.test(article.feedId ?? '')) return article;
  try {
    const file = resolve(directory, article.feedId, 'body.mjs');
    const exists = await stat(file).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!exists) return article;
    const { readBody } = await import(pathToFileURL(file).href);
    const body = await readBody(article.url, async url =>
      (await fetchFeed(url, { followRedirects: false, timeoutMs: 5000, maxResponseBytes: 500000 })).body.toString('utf8'));
    if (typeof body !== 'string' || !body.trim()) throw new Error('Missing article body');
    return { ...article, excerpt: body.trim().slice(0, 4000) };
  } catch {
    console.warn('Article body unavailable; using feed excerpt', { feedId: article.feedId });
    return article;
  }
}
