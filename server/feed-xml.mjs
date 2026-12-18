import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser';
import { fetchFeed } from './fetch-feed.mjs';

const parser = new XMLParser({
  ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false,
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
  if (/<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new Error('Invalid feed XML');
  }
  const data = parser.parse(xml);
  const entries = data.rss?.channel?.item ?? data.RDF?.item ?? data.feed?.entry;
  if (!entries && !data.rss?.channel && !data.RDF && !data.feed) throw new Error('Unsupported feed');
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
    if (!Array.isArray(result)) throw new Error('Feed extractor must return an array');
    const candidates = result.map(entry => {
      if (typeof entry?.url !== 'string' || !entry.url.trim() ||
        typeof entry.title !== 'string' || !text(entry.title) ||
        typeof entry.excerpt !== 'string' ||
        (entry.published !== null && !Number.isFinite(entry.published)) ||
        (entry.entryKey !== undefined && (typeof entry.entryKey !== 'string' || !entry.entryKey.trim()))) {
        throw new Error('Invalid candidate returned by feed extractor');
      }
      return normalizeArticle(entry, feed, response.url);
    });
    return { articles, candidates };
  } catch {
    // Standard articles are still usable when only the AI extractor fails.
    return { articles, next, candidates: undefined };
  }
}


export async function collectFeed(feed, extract, { maxPages = 5, timeoutMs, maxResponseBytes } = {}) {
  const articles = new Map();
  const candidates = new Map();
  const visited = new Set();
  let extractionFailed = false;
  let url = new URL(feed.url);
  let origin;
  for (let page = 0; page < maxPages; page++) {
    url.hash = '';
    if (visited.has(url.href)) break;
    visited.add(url.href);
    const response = await fetchFeed(url.href, { timeoutMs, maxResponseBytes, followRedirects: page === 0 });
    const base = new URL(response.url);
    base.hash = '';
    origin ??= base.origin;
    visited.add(base.href);
    const result = await collectPage(feed, extract, response);
    for (const article of result.articles) {
      if (!articles.has(article.url)) articles.set(article.url, article);
    }
    extractionFailed ||= result.candidates === undefined;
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
  return { articles: [...articles.values()], candidates: extractionFailed ? undefined : [...candidates.values()] };
}

export function rss(title, items, updatedAt) {
  const namespaces = items.some(item => item['dc:source'])
    ? { '@_xmlns:dc': 'http://purl.org/dc/elements/1.1/' }
    : {};
  return new XMLBuilder({ ignoreAttributes: false }).build({
    rss: { '@_version': '2.0', ...namespaces, channel: {
      title, link: '/', description: title,
      lastBuildDate: new Date(updatedAt).toUTCString(), item: items,
    } },
  });
}
