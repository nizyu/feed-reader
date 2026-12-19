import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stat } from 'node:fs/promises';
import { feedIdPattern } from './feed-config.mjs';
import { fetchArticleText, readArticlePage } from './article-page.mjs';
import { FeedCollectionError } from './fetch-feed.mjs';

const maxBodyCharacters = 24_000;
const omission = '\n\n[中略]\n\n';

export function snapshotArticles(snapshot) {
  return Object.entries(snapshot).flatMap(([path, articles]) => {
    const feedId = /^\/feeds\/([^/]+)\.xml$/.exec(path)?.[1];
    return articles.map(article => ({ ...article, feedId }));
  });
}

function limitBody(body) {
  if (body.length <= maxBodyCharacters) return body;
  const head = body.slice(0, 16_000);
  const tail = body.slice(-(maxBodyCharacters - head.length - omission.length));
  const headBreak = head.lastIndexOf('\n\n');
  const tailBreak = tail.indexOf('\n\n');
  return (headBreak > 0 ? head.slice(0, headBreak) : head) + omission +
    (tailBreak >= 0 ? tail.slice(tailBreak + 2) : tail);
}

async function readBodyLoader(directory, feedId) {
  if (!directory || !feedIdPattern.test(feedId ?? '')) return undefined;
  const file = resolve(directory, feedId, 'body.mjs');
  const exists = await stat(file).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!exists) return undefined;
  const { readBody } = await import(pathToFileURL(file).href);
  if (typeof readBody !== 'function') throw new Error('Invalid article body loader');
  return readBody;
}

export async function withArticleEvidence(article, directory, record, { sharedLink = false, readPage = readArticlePage } = {}) {
  let stage = 'load-body-loader';
  try {
    const readBody = await readBodyLoader(directory, article.feedId);
    if (!readBody && sharedLink) {
      record('feedOnly');
      return article;
    }
    stage = readBody ? 'feed-body-loader' : 'article-page';
    const body = readBody ? await readBody(article.url, fetchArticleText) : await readPage(article.url);
    stage = 'validate-body';
    if (typeof body !== 'string' || !body.trim()) throw new Error('Missing article body');
    record('used');
    return { ...article, excerpt: limitBody(body.trim()) };
  } catch (error) {
    record('failed');
    const diagnostic = error instanceof FeedCollectionError ? error.diagnostic : undefined;
    console.warn('Article body unavailable; using RSS excerpt', {
      feedId: feedIdPattern.test(article.feedId ?? '') ? article.feedId : '(unknown)',
      stage,
      ...(diagnostic && { reason: diagnostic.reason, status: diagnostic.status }),
    });
    return article;
  }
}
