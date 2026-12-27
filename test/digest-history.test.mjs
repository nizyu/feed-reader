import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { XMLParser } from 'fast-xml-parser';
import { digestArticleId, mergeDigestHistory, previouslyRecommended } from '../server/digest-history.mjs';
import { publishDigestHistory, readDigestHistory } from '../server/digest-s3.mjs';
import { rss } from '../server/feed-xml.mjs';

const now = Date.parse('2026-12-15T10:05:00Z');
const day = 86_400_000;
const parser = new XMLParser({ ignoreAttributes: false, isArray: name => name === 'item' });
const url = 'https://example.test/article?a=1&b=2';

function draft(date, ...titles) {
  const items = titles.map(title => ({
    title, link: url, description: '公開説明 & details', 'dc:source': 'AWS & IAM',
  }));
  return rss('今日のおすすめ', items, date);
}

const channelOf = xml => parser.parse(xml).rss.channel;

test('history migrates an undated legacy digest, keeps ranking, and applies the requested retention', () => {
  const old = draft(now - day * 2, 'At the cutoff');
  const before = mergeDigestHistory(old, draft(now - day, 'Previous <item>'), 7);
  const current = rss('今日のおすすめ', ['body', 'feed'].map((evidence, index) => ({
    title: ['First', 'Second'][index], link: url, 'dc:source': 'AWS & IAM', 'fr:evidence': evidence,
  })), now);
  const history = channelOf(mergeDigestHistory(before, current, 2));
  assert.equal(history.lastBuildDate, new Date(now).toUTCString());
  assert.deepEqual(history.item.map(item => item.title), ['First', 'Second', 'Previous <item>']);
  assert.deepEqual(history.item.map(item => item['fr:evidence']), ['body', 'feed', undefined]);
  assert.equal(history.item[2].pubDate, new Date(now - day).toUTCString());
  assert.ok(history.item.every(item => item.link === url && item['dc:source'] === 'AWS & IAM'));
  assert.equal(new Set(history.item.map(item => item.guid['#text'])).size, 3);
  assert.ok(history.item.every(item => item.guid['@_isPermaLink'] === 'false'));
});

test('empty and retried generations preserve earlier runs and deduplicate within the same timestamp', () => {
  const first = mergeDigestHistory(undefined, draft(now - day, 'First run'), 7);
  const empty = mergeDigestHistory(first, draft(now), 7);
  assert.deepEqual(channelOf(empty).item.map(item => item.title), ['First run']);
  assert.equal(channelOf(empty).lastBuildDate, new Date(now).toUTCString());
  const retry = mergeDigestHistory(empty, draft(now, 'Retry'), 7);
  assert.equal(mergeDigestHistory(retry, draft(now, 'Retry'), 7), retry);
  const older = mergeDigestHistory(retry, draft(now - day * 2, 'Delayed run'), 7);
  assert.equal(channelOf(older).lastBuildDate, new Date(now).toUTCString());
  assert.deepEqual(channelOf(older).item.map(item => item.title), ['Retry', 'First run', 'Delayed run']);
});

test('invalid saved history is rejected before publishing a replacement', () => {
  assert.throws(() => mergeDigestHistory('<rss>', draft(now), 7), /Invalid digest RSS/);
});

test('initial S3 publication is create-only and remerges a concurrent write', async () => {
  const earlier = draft(now - day, 'Concurrent digest');
  let reads = 0;
  let writes = 0;
  const s3 = { send: async command => {
    assert.equal(command.input.Bucket, 'site');
    assert.equal(command.input.Key, 'summaries/daily.xml');
    if (command instanceof GetObjectCommand) {
      if (++reads === 1) throw { $metadata: { httpStatusCode: 403 } };
      return { ETag: '"current"', Body: { transformToString: async () => earlier } };
    }
    assert.ok(command instanceof PutObjectCommand);
    if (++writes === 1) {
      assert.equal(command.input.IfNoneMatch, '*');
      assert.equal(command.input.IfMatch, undefined);
      throw { $metadata: { httpStatusCode: 412 } };
    }
    assert.equal(command.input.IfMatch, '"current"');
    assert.equal(command.input.IfNoneMatch, undefined);
    assert.deepEqual(channelOf(command.input.Body).item.map(item => item.title), ['New digest', 'Concurrent digest']);
  } };
  await publishDigestHistory(s3, 'site', draft(now, 'New digest'), 7);
  assert.equal(reads, 2);
  assert.equal(writes, 2);
});

function identified(date, ...articles) {
  return rss('今日のおすすめ', articles.map(article => ({
    title: article.title, link: article.url, description: article.title,
    'fr:articleId': digestArticleId(article), 'fr:evidence': 'body',
  })), date);
}

test('stable IDs deduplicate repeated articles even if the title changes and keep distinct updates sharing a URL', () => {
  const first = { url, title: 'Original', entryKey: 'private-key-one' };
  const second = { url, title: 'Same URL, different update', entryKey: 'private-key-two' };
  const changed = { ...first, title: 'New title' };
  const before = identified(now - day, first, second);
  const isSeen = previouslyRecommended(before, 7, now);
  assert.equal(isSeen(changed), true);
  assert.equal(isSeen(second), true);
  assert.equal(isSeen({ ...second, entryKey: 'third' }), false);
  const xml = mergeDigestHistory(before, identified(now, changed), 7);
  assert.deepEqual(channelOf(xml).item.map(item => item.title), ['New title', second.title]);
  assert.equal(channelOf(xml).item[0]['fr:articleId'], digestArticleId(first));
  assert.doesNotMatch(xml, /private-key/);
});

test('legacy histories collapse repeated public link/title pairs but retain separate updates at one URL', () => {
  const previous = rss('今日のおすすめ', [
    { title: 'Repeated', link: url, pubDate: new Date(now - day).toUTCString() },
    { title: 'Repeated', link: url, pubDate: new Date(now - day * 2).toUTCString() },
    { title: 'Separate', link: url, pubDate: new Date(now - day * 2).toUTCString() },
  ], now - day);
  const seen = previouslyRecommended(previous, 7, now);
  assert.equal(seen({ url, title: 'Repeated', entryKey: 'new-key' }), true);
  assert.equal(seen({ url, title: 'New update', entryKey: 'newer-key' }), false);
  const merged = mergeDigestHistory(previous, identified(now, { url, title: 'Repeated', entryKey: 'new-key' }), 7);
  assert.deepEqual(channelOf(merged).item.map(item => item.title), ['Repeated', 'Separate']);
  assert.equal(previouslyRecommended(previous, 1, now)({ url, title: 'Repeated' }), false);
});

test('same-second publications preserve distinct articles and an empty rerun does not erase them', () => {
  const first = { url, title: 'First', entryKey: 'a' };
  const second = { url, title: 'Second', entryKey: 'b' };
  const prior = identified(now, first);
  const merged = mergeDigestHistory(prior, identified(now, second), 7);
  assert.deepEqual(channelOf(merged).item.map(item => item.title), ['Second', 'First']);
  assert.equal(mergeDigestHistory(merged, draft(now), 7), merged);
});

test('reads prior S3 history before selection or handles a missing object', async () => {
  const old = draft(now - day, 'Already selected');
  const s3 = { send: async command => {
    assert.ok(command instanceof GetObjectCommand);
    assert.equal(command.input.Key, 'summaries/daily.xml');
    return { ETag: '"etag"', Body: { transformToString: async () => old } };
  } };
  assert.equal(await readDigestHistory(s3, 'site'), old);
  s3.send = async () => { throw { name: 'NoSuchKey' }; };
  assert.equal(await readDigestHistory(s3, 'site'), undefined);
  s3.send = async () => { throw { $metadata: { httpStatusCode: 500 } }; };
  await assert.rejects(readDigestHistory(s3, 'site'), error => error.$metadata.httpStatusCode === 500);
});

test('S3 remerge deduplicates the same article selected by two concurrent jobs', async () => {
  const article = { url, title: 'Concurrent selection', entryKey: 'same-key' };
  const other = { url, title: 'Distinct update', entryKey: 'another-key' };
  let writes = 0;
  let reads = 0;
  const s3 = { send: async command => {
    if (command instanceof GetObjectCommand) {
      if (++reads === 1) throw { name: 'NoSuchKey' };
      return { ETag: '"new"', Body: { transformToString: async () => identified(now, article, other) } };
    }
    if (++writes === 1) throw { $metadata: { httpStatusCode: 412 } };
    assert.equal(command.input.IfMatch, '"new"');
    assert.deepEqual(channelOf(command.input.Body).item.map(item => item.title), ['Concurrent selection', 'Distinct update']);
  } };
  await publishDigestHistory(s3, 'site', identified(now, article), 7);
  assert.equal(writes, 2);
});
