import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser';
import { FeedCollectionError, fetchFeed } from './fetch-feed.mjs';

const parser = new XMLParser({
  ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false, htmlEntities: true,
  processEntities: { enabled: true, maxEntitySize: 256, maxTotalExpansions: 100_000 },
  isArray: name => ['item', 'entry', 'link'].includes(name),
});

function text(value) {
  return String(value?.['#text'] ?? value ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeArticle({ entryKey, url, title, published, excerpt }, feed, base) {
  const link = new URL(url, base);
  if (!['http:', 'https:'].includes(link.protocol) || link.username || link.password) {
    throw new Error('Invalid article link');
  }
  return {
    entryKey: entryKey === undefined ? link.href : JSON.stringify([feed.id, entryKey.trim()]),
    url: link.href,
    title: text(title).slice(0, 240),
    published,
    source: feed.name,
    excerpt: text(excerpt).slice(0, 500),
  };
}

async function collectPage(feed, extract, response) {
  const xml = response.body.toString('utf8');
  if (/<!DOCTYPE/i.test(xml)) throw new FeedCollectionError('xml', 'doctype');
  if (!xml.trim()) throw new FeedCollectionError('xml', 'empty-document');
  const validation = XMLValidator.validate(xml);
  if (validation !== true) {
    const { line, col } = validation.err;
    throw new FeedCollectionError('xml', 'invalid-xml', { line, column: col });
  }
  let data;
  try {
    data = parser.parse(xml);
  } catch {
    throw new FeedCollectionError('xml', 'parse-error');
  }
  const entries = data.rss?.channel?.item ?? data.RDF?.item ?? data.feed?.entry;
  if (!entries && !data.rss?.channel && !data.RDF && !data.feed) throw new FeedCollectionError('xml', 'unsupported-format');
  const links = (data.feed ?? data.rss?.channel ?? data.RDF)?.link;
  const next = links?.find(link => link?.['@_rel'] === 'next')?.['@_href'];
  const articles = [];
  for (const entry of entries ?? []) {
    if (!entry) continue;
    const published = Date.parse(text(entry.pubDate ?? entry.published ?? entry.updated ?? entry.date));
    const link = entry.link?.find(value => !value?.['@_rel'] || value['@_rel'] === 'alternate');
    const raw = link?.['@_href'] ?? text(link);
    const title = text(entry.title);
    if (!raw || !title) continue;
    try {
      articles.push(normalizeArticle({
        url: raw, title, published: Number.isFinite(published) ? published : null,
        excerpt: entry.description ?? entry.summary ?? entry.content,
      }, feed, response.url));
    } catch {
      continue;
    }
  }
  if (extract === undefined) return { articles, next, candidates: articles };
  try {
    const result = await extract({ entries: entries ?? [], url: response.url });
    if (!Array.isArray(result)) throw new FeedCollectionError('extractor', 'invalid-return-type');
    const candidates = result.map(entry => {
      if (typeof entry?.url !== 'string' || !entry.url.trim() ||
        typeof entry.title !== 'string' || !text(entry.title) ||
        typeof entry.excerpt !== 'string' ||
        (entry.published !== null && !Number.isFinite(entry.published)) ||
        (entry.entryKey !== undefined && (typeof entry.entryKey !== 'string' || !entry.entryKey.trim()))) {
        throw new FeedCollectionError('extractor', 'invalid-candidate');
      }
      return normalizeArticle(entry, feed, response.url);
    });
    return { articles, candidates };
  } catch (error) {
    // Standard articles are still usable when only the AI extractor fails.
    return { articles, next, extractionReason: error instanceof FeedCollectionError ? error.message : 'extractor-error' };
  }
}


export async function collectFeed(feed, extract, { maxPages = 5, timeoutMs, maxResponseBytes } = {}) {
  const articles = new Map();
  const candidates = new Map();
  const visited = new Set();
  let extractionFailure;
  let url = new URL(feed.url);
  let origin;
  for (let page = 0; page < maxPages; page++) {
    url.hash = '';
    if (visited.has(url.href)) break;
    visited.add(url.href);
    let result;
    let base;
    try {
      const response = await fetchFeed(url.href, { timeoutMs, maxResponseBytes, followRedirects: page === 0 });
      base = new URL(response.url);
      result = await collectPage(feed, extract, response);
    } catch (error) {
      const { stage, reason, ...details } = error instanceof FeedCollectionError
        ? error.diagnostic
        : { stage: 'collection', reason: 'unexpected-error' };
      throw new FeedCollectionError(stage, reason, { ...details, page: page + 1 });
    }
    base.hash = '';
    origin ??= base.origin;
    visited.add(base.href);
    for (const article of result.articles) {
      if (!articles.has(article.url)) articles.set(article.url, article);
    }
    if (result.extractionReason && !extractionFailure) {
      extractionFailure = { stage: 'extractor', reason: result.extractionReason, page: page + 1 };
    }
    for (const candidate of result.candidates ?? []) {
      if (!candidates.has(candidate.entryKey)) candidates.set(candidate.entryKey, candidate);
    }
    if (!result.next) break;
    try {
      url = new URL(result.next, base);
    } catch {
      break;
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin || url.username || url.password) break;
  }
  return {
    articles: [...articles.values()],
    candidates: extractionFailure ? undefined : [...candidates.values()],
    extractionFailure,
  };
}

export function rss(title, items, updatedAt) {
  const namespaces = items.some(item => item['dc:source'])
    ? { '@_xmlns:dc': 'http://purl.org/dc/elements/1.1/' }
    : {};
  if (items.some(item => item['fr:evidence'] || item['fr:articleId'])) namespaces['@_xmlns:fr'] = 'https://github.com/nizyu/feed-reader/ns';
  return new XMLBuilder({ ignoreAttributes: false }).build({
    rss: { '@_version': '2.0', ...namespaces, channel: {
      title, link: '/', description: title,
      lastBuildDate: new Date(updatedAt).toUTCString(), item: items,
    } },
  });
}
