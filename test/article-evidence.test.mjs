import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { snapshotArticles, withArticleEvidence } from '../server/article-evidence.mjs';

test('snapshot path scopes optional description evidence and preserves failed or unconfigured excerpts', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'digest-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const entry = { excerpt: 'RSS', url: 'https://example.com/story' };
  const [configured, absent] = snapshotArticles({ '/feeds/sre.xml': [entry], '/feeds/blog.xml': [entry] });
  await mkdir(join(directory, 'sre'));
  await writeFile(join(directory, 'sre/body.mjs'), "export function readBody(url) { if (!url) throw Error(); return 'x'.repeat(5000) }");
  const outcomes = [];
  const record = outcome => outcomes.push(outcome);
  assert.equal((await withArticleEvidence(configured, directory, record)).excerpt.length, 4000);
  assert.equal((await withArticleEvidence(absent, directory, record)).excerpt, 'RSS');
  assert.equal((await withArticleEvidence({ ...configured, url: '' }, directory, record)).excerpt, 'RSS');
  assert.deepEqual(outcomes, ['used', 'missing', 'failed']);
});
