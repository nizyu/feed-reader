import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCandidates } from '../server/recommendation-candidates.mjs';

test('candidate preparation keeps the newest entries and applies the limit after deduplication', () => {
  const now = Date.parse('2026-12-15T12:00:00Z');
  const boundary = now - 86_400_000;
  const url = 'https://example.test/release-notes';
  const item = (title, published, identity = {}) => ({ title, published, url, ...identity });
  const articles = [
    item('Unknown date', null),
    item('Future', now + 1),
    item('Too old', boundary - 1),
    item('Older copy of update two', now - 3, { entryKey: 'two' }),
    item('Legacy article at boundary', boundary),
    item('Legacy article duplicate', boundary, { entryKey: url }),
    item('Update one', now - 1, { entryKey: 'one' }),
    item('Update two', now, { entryKey: 'two' }),
  ];
  const identities = candidates => candidates.map(({ id, title }) => [id, title]);
  assert.deepEqual(identities(buildCandidates(articles, { now, maxCandidates: 3 })), [
    ['1', 'Update two'], ['2', 'Update one'], ['3', 'Legacy article at boundary'],
  ]);
  const counts = Object.create(null);
  assert.deepEqual(identities(buildCandidates(articles, { now, maxCandidates: 2, counts })), [
    ['1', 'Update two'], ['2', 'Update one'],
  ]);
  assert.deepEqual(counts['(unknown)'], { snapshot: 8, recent: 5, deduplicated: 3, alreadyRecommended: 0, candidates: 2 });
});
