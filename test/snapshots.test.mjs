import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectFeed } from '../server/feed-xml.mjs';
import { isSnapshotKey, refreshSnapshots } from '../server/snapshots.mjs';

const updated = Date.parse('2026-12-15T10:00:00Z');
const makeFeed = id => ({ id, name: id, url: `https://example.test/${id}/feed`, path: `/feeds/${id}.xml` });

function fixtureResponse(url, body) {
  const response = new Response(body);
  Object.defineProperty(response, 'url', { value: url });
  return response;
}

test('a successful feed is published, a failing one retains its snapshot, and removed feeds are pruned', async t => {
  const fresh = makeFeed('fresh');
  const failing = makeFeed('failing');
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    if (url === failing.url) return new Response(null, { status: 503 });
    assert.equal(url, fresh.url);
    return fixtureResponse(url, '<rss><channel><item><title>New</title><link>story</link><description>Private snapshot excerpt</description></item></channel></rss>');
  });
  const retained = [{ title: 'Existing article' }];
  const publish = t.mock.fn(async () => {});
  const warn = t.mock.method(console, 'warn', () => {});
  const { snapshot, failed, extractionFailed } = await refreshSnapshots({
    feeds: [fresh, failing, { name: 'Local', url: '/sample.xml' }],
    previous: { [failing.path]: retained, '/feeds/removed.xml': [{ title: 'Removed' }] },
    publish, now: updated,
  });
  assert.equal(failed, 1);
  assert.equal(extractionFailed, 0);
  assert.deepEqual(warn.mock.calls[0].arguments, ['Feed retrieval or parsing failed', { id: failing.id, stage: 'request', reason: 'http-status', status: 503, page: 1 }]);
  assert.equal(fetch.mock.callCount(), 2);
  assert.deepEqual(snapshot[failing.path], retained);
  assert.equal(snapshot['/feeds/removed.xml'], undefined);
  assert.equal(snapshot[fresh.path][0].excerpt, 'Private snapshot excerpt');
  assert.equal(publish.mock.callCount(), 1);
  const [key, xml] = publish.mock.calls[0].arguments;
  assert.equal(key, 'feeds/fresh.xml');
  assert.match(xml, /https:\/\/example\.test\/fresh\/story/);
  assert.match(xml, /<lastBuildDate>Tue, 15 Dec 2026 10:00:00 GMT<\/lastBuildDate>/);
  assert.doesNotMatch(xml, /Private snapshot excerpt/);
});

test('Atom links resolve relative to the source and non-HTTP links are ignored', async t => {
  const atom = makeFeed('atom');
  t.mock.method(globalThis, 'fetch', async url => fixtureResponse(url, `
    <feed xmlns="http://www.w3.org/2005/Atom">
      <entry><title>Valid</title><link rel="self" href="entry.xml"/><link rel="alternate" href="/article"/></entry>
      <entry><title>Unusable</title><link href="mailto:test@example.test"/></entry>
    </feed>`));
  const { articles } = await collectFeed(atom);
  assert.deepEqual(articles.map(({ title, url }) => ({ title, url })), [
    { title: 'Valid', url: 'https://example.test/article' },
  ]);
});

test('extractors split only private candidates and extraction failures still publish standard RSS', async t => {
  const grouped = makeFeed('grouped');
  const failing = makeFeed('failing');
  const firstRun = makeFeed('first-run');
  const empty = makeFeed('empty');
  const fetch = t.mock.method(globalThis, 'fetch', async url => fixtureResponse(url, `
    <feed xmlns="http://www.w3.org/2005/Atom">
      <entry><title>December 15 updates</title><link href="/release"/><content type="html">Release details</content></entry>
    </feed>`));
  const extractors = new Map([
    [grouped.id, ({ entries, url }) => {
      assert.equal(url, grouped.url);
      assert.equal(entries[0].content['#text'], 'Release details');
      return ['one', 'two'].map(entryKey => ({
        entryKey, url: '/release', title: 'Update ' + entryKey, excerpt: 'Private details', published: updated,
      }));
    }],
    [failing.id, () => [{ url: 'file:///invalid', title: 'Invalid link', excerpt: '', published: null }]],
    [firstRun.id, async () => { throw new Error('private upstream detail'); }],
    [empty.id, () => []],
  ]);
  const retained = [{ title: 'Previous candidate' }];
  const publish = t.mock.fn();
  const warn = t.mock.method(console, 'warn', () => {});
  const { snapshot, failed, extractionFailed } = await refreshSnapshots({
    feeds: [grouped, failing, firstRun, empty],
    previous: { [failing.path]: retained, [empty.path]: retained },
    extractors, publish, now: updated,
  });
  assert.equal(failed, 0);
  assert.equal(extractionFailed, 2);
  assert.deepEqual(warn.mock.calls.map(call => call.arguments), [
    ['Digest candidate extraction failed', { id: failing.id, stage: 'extractor', reason: 'extractor-error', page: 1 }],
    ['Digest candidate extraction failed', { id: firstRun.id, stage: 'extractor', reason: 'extractor-error', page: 1 }],
  ]);
  assert.equal(fetch.mock.callCount(), 4);
  assert.deepEqual(snapshot[failing.path], retained);
  assert.equal(snapshot[firstRun.path], undefined);
  assert.deepEqual(snapshot[empty.path], []);
  const candidates = snapshot[grouped.path];
  assert.deepEqual(candidates.map(({ title, url, source }) => ({ title, url, source })), [
    { title: 'Update one', url: 'https://example.test/release', source: grouped.name },
    { title: 'Update two', url: 'https://example.test/release', source: grouped.name },
  ]);
  assert.notEqual(candidates[0].entryKey, candidates[1].entryKey);
  const published = new Map(publish.mock.calls.map(call => call.arguments));
  assert.deepEqual([...published.keys()], [grouped, failing, firstRun, empty].map(feed => feed.path.slice(1)));
  for (const xml of published.values()) {
    assert.match(xml, /December 15 updates/);
    assert.doesNotMatch(xml, /Update one|Update two|Private details/);
  }
});

test('only generated RSS keys are eligible for cleanup', () => {
  for (const key of ['feeds/aws-security.xml', 'feeds/zenn.xml']) assert.equal(isSnapshotKey(key), true);
  for (const key of ['feeds/nested/feed.xml', 'feeds/.xml', 'private/feed-snapshot.json', 'summaries/daily.xml']) {
    assert.equal(isSnapshotKey(key), false);
  }
});

test('paged RSS merges current entries, ignores old entries and stops at a cycle', async t => {
  const feed = makeFeed('paged');
  const second = feed.url + '?page=2';
  const item = (title, link, date) =>
    '<item><title>' + title + '</title><link>' + link + '</link>' +
    (date ? '<pubDate>' + date + '</pubDate>' : '') + '</item>';
  const page = (next, items) => '<rss xmlns:atom="http://www.w3.org/2005/Atom"><channel>' +
    '<atom:link rel="next" href="' + next + '"/>' + items + '</channel></rss>';
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    if (url === feed.url) return fixtureResponse(url, page('?page=2', item('Latest', '/shared')));
    assert.equal(url, second);
    return fixtureResponse(url, page(feed.url, item('Duplicate', '/shared') +
      item('Recent', '/recent', '2026-12-14T10:00:00Z') +
      item('Too old', '/old', '2026-12-12T10:00:00Z')));
  });
  const publish = t.mock.fn();
  const { snapshot, failed } = await refreshSnapshots({
    feeds: [feed], previous: { [feed.path]: [{ title: 'Gone' }] }, publish,
    now: updated, feedCollection: { maxArticleAgeDays: 1 },
  });
  assert.equal(failed, 0);
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments[0]), [feed.url, second]);
  assert.deepEqual(snapshot[feed.path].map(article => article.title), ['Latest', 'Recent']);
  assert.match(publish.mock.calls[0].arguments[1], /Latest.*Recent/);
  assert.doesNotMatch(publish.mock.calls[0].arguments[1], /Too old|Gone|Duplicate/);
});

test('Atom paging respects the page limit and does not fetch cross-origin links', async t => {
  const feed = makeFeed('paged');
  let next = '?page=2';
  const fetch = t.mock.method(globalThis, 'fetch', async url => fixtureResponse(url,
    '<feed><link rel="next" href="' + next + '"/></feed>'));
  await collectFeed(feed, undefined, { maxPages: 1 });
  assert.equal(fetch.mock.callCount(), 1);
  next = 'https://other.example/feed';
  await collectFeed(feed);
  assert.equal(fetch.mock.callCount(), 2);
});

test('collection diagnostics identify a failed page without logging upstream content or URLs', async t => {
  const feed = makeFeed('paged');
  t.mock.method(globalThis, 'fetch', async url => fixtureResponse(url, url === feed.url
    ? '<feed><link rel="next" href="?page=2&amp;token=private"/></feed>'
    : '<rss><channel><private-field></channel></rss>'));
  const warn = t.mock.method(console, 'warn', () => {});
  const { failed } = await refreshSnapshots({ feeds: [feed], previous: {}, publish: t.mock.fn() });
  assert.equal(failed, 1);
  const [message, diagnostic] = warn.mock.calls[0].arguments;
  assert.equal(message, 'Feed retrieval or parsing failed');
  assert.equal(diagnostic.stage, 'xml');
  assert.equal(diagnostic.reason, 'invalid-xml');
  assert.equal(diagnostic.page, 2);
  assert.equal(diagnostic.line, 1);
  assert.doesNotMatch(JSON.stringify(diagnostic), /private|example\.test/);
});

test('decodes numeric character references in RDF titles before publishing the snapshot', async t => {
  const feed = makeFeed('hatena-technology');
  t.mock.method(globalThis, 'fetch', async url => fixtureResponse(url,
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><item>' +
    '<title>&#x6280;&#34899; &amp; Web</title><link>https://example.test/story</link>' +
    '</item></rdf:RDF>'));
  const publish = t.mock.fn(async () => {});
  const { snapshot } = await refreshSnapshots({
    feeds: [feed], previous: {}, publish, now: updated,
  });
  assert.equal(snapshot[feed.path][0].title, '技術 & Web');
  assert.match(publish.mock.calls[0].arguments[1], /<title>技術 &amp; Web<\/title>/);
});
