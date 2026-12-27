import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { articleAction, browserActionId, normalizeExternalActions, runBrowserAction } from '../external-actions.mjs';

const fixture = JSON.parse(await readFile(new URL('./fixtures/external-actions.json', import.meta.url), 'utf8'));
const item = {
  link: 'https://example.test/記事?a=1&b=%25#見出し',
  title: '日本語 & title + #',
  description: '概要\nおすすめ理由',
};

test('external action settings preserve order and only allow supported unique IDs', () => {
  assert.deepEqual(normalizeExternalActions(), fixture.defaultActions);
  assert.deepEqual(normalizeExternalActions(null), fixture.defaultActions);
  assert.deepEqual(normalizeExternalActions(fixture.configuredActions), fixture.configuredActions);
  assert.deepEqual(normalizeExternalActions([]), []);
  for (const value of ['chatgpt', ['unknown'], ['share'], ['copy'], ['chatgpt', 'chatgpt'], [null], [{ id: 'chatgpt' }]]) {
    assert.throws(() => normalizeExternalActions(value), /unique supported action IDs/);
  }
});

test('link actions encode the original URL and title without sending the description', () => {
  const chatgpt = new URL(articleAction('chatgpt', item).href);
  assert.equal(chatgpt.origin, 'https://chatgpt.com');
  assert.equal(chatgpt.searchParams.get('q'), [
    '次の記事を読み、要点を日本語で3つ以内にまとめてください。',
    '記事を読めない場合は、その旨を伝えてください。',
    item.link,
  ].join('\n'));
  const raindrop = new URL(articleAction('raindrop', item).href);
  assert.equal(raindrop.origin + raindrop.pathname, 'https://app.raindrop.io/add');
  assert.deepEqual(Object.fromEntries(raindrop.searchParams), { link: item.link, title: item.title });
  const hatena = new URL(articleAction('hatena', item).href);
  assert.equal(hatena.origin + hatena.pathname, 'https://b.hatena.ne.jp/entry/panel/');
  assert.deepEqual(Object.fromEntries(hatena.searchParams), { url: item.link, btitle: item.title });
});

test('browser action automatically selects share or copy for each article payload', () => {
  const share = async () => {};
  assert.equal(browserActionId(item, {}), 'copy');
  assert.equal(browserActionId(item, { share }), 'share');
  assert.equal(browserActionId(item, { share, canShare: data => data.url === item.link && data.text === item.description }), 'share');
  assert.equal(browserActionId(item, { share, canShare: () => false }), 'copy');
  assert.equal(browserActionId(item, { share, canShare: () => { throw new Error('Unavailable'); } }), 'copy');
});

test('share provides the article URL, title and available digest description', async t => {
  const share = t.mock.fn(async () => {});
  const writeText = t.mock.fn(async () => {});
  const browser = { share, clipboard: { writeText } };
  assert.equal(await runBrowserAction('share', item, browser), 'shared');
  assert.deepEqual(share.mock.calls[0].arguments, [{ url: item.link, title: item.title, text: item.description }]);
  assert.equal(await runBrowserAction('share', { link: item.link, title: item.title }, browser), 'shared');
  assert.deepEqual(share.mock.calls[1].arguments, [{ url: item.link, title: item.title }]);
  assert.equal(writeText.mock.callCount(), 0);
});

test('share cancellation does not copy the URL', async t => {
  const writeText = t.mock.fn(async () => {});
  const share = async () => { throw new DOMException('Cancelled', 'AbortError'); };
  assert.equal(await runBrowserAction('share', item, { share, clipboard: { writeText } }), 'cancelled');
  assert.equal(writeText.mock.callCount(), 0);
});

test('missing, rejected, or unavailable share falls back to URL copy', async t => {
  const writeText = t.mock.fn(async () => {});
  const clipboard = { writeText };
  const share = t.mock.fn(async () => { throw new DOMException('Not allowed', 'NotAllowedError'); });
  assert.equal(await runBrowserAction('share', item, { clipboard }), 'copied');
  assert.equal(await runBrowserAction('share', item, { share, clipboard, canShare: () => false }), 'copied');
  assert.equal(share.mock.callCount(), 0);
  assert.equal(await runBrowserAction('share', item, { share, clipboard }), 'copied');
  assert.equal(await runBrowserAction('copy', item, { share, clipboard }), 'copied');
  assert.equal(share.mock.callCount(), 1);
  assert.deepEqual(writeText.mock.calls.map(call => call.arguments), Array(4).fill([item.link]));
});

test('unavailable and rejected clipboard produce manual copy fallback', async () => {
  assert.equal(await runBrowserAction('copy', item, {}), 'manual');
  assert.equal(await runBrowserAction('share', item, {}), 'manual');
  assert.equal(await runBrowserAction('copy', item, {
    clipboard: { writeText: async () => { throw new Error('Denied'); } },
  }), 'manual');
});
