import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectFeed } from '../server/feed-xml.mjs';
import { isSnapshotKey, refreshSnapshots } from '../server/snapshots.mjs';

const updated = Date.parse('2026-12-15T10:00:00Z');
const makeFeed = id => ({ name: id, url: `https://example.test/${id}/feed`, path: `/feeds/${id}.xml` });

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
  const { snapshot, failed } = await refreshSnapshots({
    feeds: [fresh, failing, { name: 'Local', url: '/sample.xml' }],
    previous: { [failing.path]: retained, '/feeds/removed.xml': [{ title: 'Removed' }] },
    publish, now: updated,
  });
  assert.equal(failed, 1);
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
  const articles = await collectFeed(atom);
  assert.deepEqual(articles.map(({ title, url }) => ({ title, url })), [
    { title: 'Valid', url: 'https://example.test/article' },
  ]);
});

test('only generated RSS keys are eligible for cleanup', () => {
  for (const key of ['feeds/aws-security.xml', 'feeds/zenn.xml']) assert.equal(isSnapshotKey(key), true);
  for (const key of ['feeds/nested/feed.xml', 'feeds/.xml', 'private/feed-snapshot.json', 'summaries/daily.xml']) {
    assert.equal(isSnapshotKey(key), false);
  }
});
