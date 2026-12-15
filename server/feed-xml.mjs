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

export async function collectFeed(feed) {
  const response = await fetchFeed(feed.url);
  const xml = response.body.toString('utf8');
  if (/<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new Error('Invalid feed XML');
  }
  const data = parser.parse(xml);
  const entries = data.rss?.channel?.item ?? data.RDF?.item ?? data.feed?.entry;
  if (!entries && !data.rss?.channel && !data.RDF && !data.feed) throw new Error('Unsupported feed');
  const articles = [];
  for (const entry of entries ?? []) {
    if (!entry) continue;
    const published = Date.parse(text(entry.pubDate ?? entry.published ?? entry.updated ?? entry.date));
    const link = entry.link?.find(value => !value?.['@_rel'] || value['@_rel'] === 'alternate');
    const raw = link?.['@_href'] ?? text(link);
    const title = text(entry.title).slice(0, 240);
    if (!raw || !title) continue;
    try {
      const url = new URL(raw, response.url);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) continue;
      articles.push({
        url: url.href, title, published: Number.isFinite(published) ? published : null, source: feed.name,
        excerpt: text(entry.description ?? entry.summary ?? entry.content).slice(0, 500),
      });
    } catch {
      continue;
    }
  }
  return articles;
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
