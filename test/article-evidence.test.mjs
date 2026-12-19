import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchArticleText, readArticlePage } from '../server/article-page.mjs';
import { snapshotArticles, withArticleEvidence } from '../server/article-evidence.mjs';

test('snapshot path scopes optional description evidence and preserves shared-link and failed excerpts', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'digest-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const entry = { excerpt: 'RSS', url: 'https://example.com/story' };
  const [configured, absent] = snapshotArticles({ '/feeds/sre.xml': [entry], '/feeds/blog.xml': [entry] });
  await mkdir(join(directory, 'sre'));
  await writeFile(join(directory, 'sre/body.mjs'), "export function readBody(url) { if (!url) throw Error(); return 'x'.repeat(25000) }");
  const outcomes = [];
  const record = outcome => outcomes.push(outcome);
  assert.equal((await withArticleEvidence(configured, directory, record)).excerpt.length, 24000);
  assert.equal((await withArticleEvidence(absent, directory, record, { sharedLink: true })).excerpt, 'RSS');
  assert.equal((await withArticleEvidence({ ...configured, url: '' }, directory, record)).excerpt, 'RSS');
  assert.deepEqual(outcomes, ['used', 'feedOnly', 'failed']);
});

test('reads article Markdown and rejects non-public URL forms', async () => {
  const url = 'https://example.com/story';
  const article = { url, excerpt: 'RSS' };
  const html = '<html><body><nav>Navigation</nav><article><h2>Configuration</h2><p>Set <code>enabled</code> to true to enable collection for this service.</p></article></body></html>';
  const loaded = await withArticleEvidence(article, undefined, () => {}, {
    readPage: value => readArticlePage(value, async () => html),
  });
  assert.match(loaded.excerpt, /Configuration/);
  assert.match(loaded.excerpt, new RegExp(String.fromCharCode(96) + 'enabled' + String.fromCharCode(96)));
  assert.doesNotMatch(loaded.excerpt, /Navigation/);
  const result = await withArticleEvidence(article, undefined, () => {}, {
    readPage: async () => { throw Error('unavailable'); },
  });
  assert.equal(result.excerpt, 'RSS');
  for (const value of ['http://127.0.0.1/', 'http://[::1]/', 'https://example.com:8080/']) {
    await assert.rejects(fetchArticleText(value), /Unsupported article URL/);
  }
});
