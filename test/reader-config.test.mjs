import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { normalizeFeeds, publishedFeeds } from '../server/feed-config.mjs';
import { readReaderConfig, requireOutputBucket } from '../server/reader-config.mjs';

test('loads local YAML and preserves multiline recommendation prompts', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'reader-config-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const uri = join(directory, 'config.yaml');
  await writeFile(uri, `feeds: []
recommendations:
  maxCandidates: 80
  maxRecommendations: 5
  preferencePrompt: |-
    IAM
    SRE
  selectionInstructions: |-
    Prioritize incidents.
    Skip release announcements.
  descriptionInstructions: |-
    Use a neutral tone.
    Explain what the article covers.
`);
  assert.deepEqual(await readReaderConfig({ uri }), {
    feeds: [],
    recommendations: {
      maxCandidates: 80,
      maxRecommendations: 5,
      preferencePrompt: 'IAM\nSRE',
      selectionInstructions: 'Prioritize incidents.\nSkip release announcements.',
      descriptionInstructions: 'Use a neutral tone.\nExplain what the article covers.',
    },
  });
});

test('loads the matching bucket and key from an S3 URI', async t => {
  const s3 = { send: t.mock.fn(async command => {
    assert.deepEqual(command.input, { Bucket: 'private-bucket', Key: 'private/config/feeds.json' });
    return { Body: { transformToString: async () => '{"feeds":[],"outputBucket":"reader-test"}' } };
  }) };
  const config = await readReaderConfig({ uri: 's3://private-bucket/private/config/feeds.json', s3 });
  assert.equal(requireOutputBucket(config), 'reader-test');
  assert.equal(s3.send.mock.callCount(), 1);
  await assert.rejects(readReaderConfig({ uri: 's3://private-bucket/', s3 }), /bucket and object key/);
  assert.equal(s3.send.mock.callCount(), 1);
});

test('invalid configuration is rejected without disclosing its contents', async () => {
  const s3 = { send: async () => ({ Body: { transformToString: async () => 'secret: [private value' } }) };
  await assert.rejects(readReaderConfig({ uri: 's3://private-bucket/config.yaml', s3 }), error => {
    assert.match(error.message, /Invalid configuration/);
    assert.doesNotMatch(error.message, /private value/);
    return true;
  });
  assert.throws(() => requireOutputBucket({}), /outputBucket/);
});

test('the public feed list includes optional filter descriptions alongside generated paths', () => {
  const source = {
    id: 'aws',
    name: 'AWS',
    url: 'https://example.test/feed?token=private',
    digestFilterDescription: ' 運用に関する記事を対象にします。\n障害対応の事例を含めます。 ',
  };
  const feeds = normalizeFeeds([
    source,
    { name: 'Local', url: '/sample.xml', digestFilterDescription: ' ' },
    { name: 'Example', url: '/example.xml' },
  ]);
  assert.deepEqual(publishedFeeds(feeds), [
    {
      name: 'AWS', url: '/feeds/aws.xml',
      digestFilterDescription: '運用に関する記事を対象にします。\n障害対応の事例を含めます。',
    },
    { name: 'Local', url: '/sample.xml' },
    { name: 'Example', url: '/example.xml' },
  ]);
  assert.throws(() => normalizeFeeds([{ ...source, digestFilterDescription: [] }]), /must be a string/);
  assert.throws(() => normalizeFeeds([source, source]), /must be unique/);
  assert.throws(() => normalizeFeeds([{ name: 'Private', url: '/private/config/feeds.json' }]), /same-origin file/);
});
