import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { rss } from './feed-xml.mjs';

// Expose only a stable digest of the private candidate key, never the key itself.
export function digestArticleId(article) {
  return createHash('sha256').update(article.entryKey ?? article.url).digest('hex');
}

const articleIdPattern = /^[a-f0-9]{64}$/;
const legacyKey = item => JSON.stringify([item.link, item.title]);

// Before article IDs were published, only the public link and title are available.
// Preserve distinct updates at a shared URL even when migrating old digests.
function historyIndex() {
  const ids = new Set();
  const legacy = new Set();
  const pairs = new Set();
  return {
    has(item) {
      const key = legacyKey(item);
      return item['fr:articleId']
        ? ids.has(item['fr:articleId']) || legacy.has(key)
        : pairs.has(key);
    },
    add(item) {
      const key = legacyKey(item);
      if (item['fr:articleId']) ids.add(item['fr:articleId']);
      else legacy.add(key);
      pairs.add(key);
    },
  };
}

const dayInMilliseconds = 86_400_000;
const parser = new XMLParser({
  parseTagValue: false,
  trimValues: false,
  isArray: name => name === 'item',
});

function readDigest(xml) {
  if (/<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new Error('Invalid digest RSS.');
  }
  const channel = parser.parse(xml).rss?.channel;
  const updated = Date.parse(channel?.lastBuildDate);
  if (!Number.isFinite(updated)) throw new Error('Digest RSS is missing its generation time.');

  const items = (channel.item ?? []).map(item => {
    const published = item.pubDate === undefined ? updated : Date.parse(item.pubDate);
    if (!Number.isFinite(published) || typeof item.title !== 'string' || typeof item.link !== 'string') {
      throw new Error('Digest RSS contains an invalid item.');
    }
    return {
      published,
      title: item.title,
      link: item.link,
      description: item.description ?? '',
      ...(typeof item['fr:articleId'] === 'string' && articleIdPattern.test(item['fr:articleId']) ? { 'fr:articleId': item['fr:articleId'] } : {}),
      ...(['body', 'feed'].includes(item['fr:evidence']) ? { 'fr:evidence': item['fr:evidence'] } : {}),
      ...(item['dc:source'] ? { 'dc:source': item['dc:source'] } : {}),
    };
  });
  return { updated, items };
}

export function previouslyRecommended(previousXml, historyDays, now) {
  const index = historyIndex();
  if (previousXml !== undefined) {
    const previous = readDigest(previousXml);
    const cutoff = Math.max(now, previous.updated) - historyDays * dayInMilliseconds;
    for (const item of previous.items) {
      if (item.published > cutoff) index.add(item);
    }
  }
  return article => index.has({
    link: article.url, title: article.title, 'fr:articleId': digestArticleId(article),
  });
}

export function mergeDigestHistory(previousXml, currentXml, historyDays) {
  const current = readDigest(currentXml);
  const previous = previousXml === undefined ? { updated: current.updated, items: [] } : readDigest(previousXml);
  const updated = Math.max(current.updated, previous.updated);
  const cutoff = updated - historyDays * dayInMilliseconds;
  const index = historyIndex();
  const kept = [...current.items, ...previous.items]
    .filter(item => item.published > cutoff)
    .sort((a, b) => b.published - a.published)
    .filter(item => {
      if (index.has(item)) return false;
      index.add(item);
      return true;
    });

  const ranks = new Map();
  const items = kept.map(({ published, ...item }) => {
    const rank = (ranks.get(published) ?? 0) + 1;
    ranks.set(published, rank);
    const date = new Date(published);
    return {
      ...item,
      pubDate: date.toUTCString(),
      guid: { '@_isPermaLink': 'false', '#text': `${date.toISOString()}/${rank}` },
    };
  });
  return rss('今日のおすすめ', items, updated);
}
