import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { rss } from './feed-xml.mjs';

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
      ...(['body', 'feed'].includes(item['fr:evidence']) ? { 'fr:evidence': item['fr:evidence'] } : {}),
      ...(item['dc:source'] ? { 'dc:source': item['dc:source'] } : {}),
    };
  });
  return { updated, items };
}

export function mergeDigestHistory(previousXml, currentXml, historyDays) {
  const current = readDigest(currentXml);
  const previous = previousXml === undefined ? { updated: current.updated, items: [] } : readDigest(previousXml);
  const updated = Math.max(current.updated, previous.updated);
  const cutoff = updated - historyDays * dayInMilliseconds;
  const kept = [...current.items, ...previous.items.filter(item => item.published !== current.updated)]
    .filter(item => item.published > cutoff)
    .sort((a, b) => b.published - a.published);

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
