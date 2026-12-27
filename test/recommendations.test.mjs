import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mergeDigestHistory } from '../server/digest-history.mjs';
import { generateRecommendations, resolveRecommendationsConfig } from '../server/recommendations.mjs';

const now = Date.parse('2026-12-15T10:00:00Z');
const config = { modelId: 'openai.gpt-oss-20b-1:0', selectionPrompt: 'private test preference' };
const articles = [
  { title: 'IAM release', excerpt: 'IAM excerpt', url: 'https://example.test/iam', published: now - 1000, source: 'AWS & IAM' },
  { title: 'SLO tooling', excerpt: 'SLO excerpt', url: 'https://example.test/slo', published: now - 2000 },
];

function response(text, stopReason = 'end_turn') {
  return {
    stopReason,
    $metadata: { requestId: 'fixture-request' },
    usage: { inputTokens: 20, outputTokens: 5 },
    output: { message: { content: [
      { reasoningContent: { reasoningText: { text: 'excluded reasoning' } } },
      { text },
    ] } },
  };
}

function stubInference(t, ...replies) {
  const infer = t.mock.fn(async () => {
    assert.ok(replies.length, 'unexpected inference request');
    return replies.shift();
  });
  return {
    infer,
    requests: () => {
      assert.equal(replies.length, 0, 'expected all replies to be consumed');
      return infer.mock.calls.map(call => call.arguments[0]);
    },
  };
}

test('defaults the region and model while requiring the unified selection prompt', () => {
  assert.deepEqual(resolveRecommendationsConfig({ selectionPrompt: ' SRE ' }), {
    region: 'us-east-1',
    modelId: 'us.openai.gpt-6-luna',
    selectionPrompt: 'SRE',
    descriptionInstructions: '',
    maxCandidates: 100,
    maxRecommendations: 3,
    historyDays: 7,
    timeoutMs: 150_000,
    articleFetchTimeoutMs: 10_000,
    maxTokens: 2048,
    retryMaxTokens: 4096,
  });
  for (const legacy of [{}, { selectionPrompt: '  ' }, { preferencePrompt: 'SRE', selectionInstructions: 'Prioritize incidents' }]) {
    assert.throws(() => resolveRecommendationsConfig(legacy), /selectionPrompt/);
  }
  assert.throws(() => resolveRecommendationsConfig({ ...config, descriptionInstructions: [] }), /descriptionInstructions/);
  for (const key of ['maxCandidates', 'maxRecommendations', 'historyDays', 'articleFetchTimeoutMs']) {
    for (const value of [0, -1, 1.5, '5', Number.MAX_SAFE_INTEGER + 1]) {
      assert.throws(() => resolveRecommendationsConfig({ ...config, [key]: value }), new RegExp(key));
    }
  }
});

test('gpt-oss uses JSON first, preserves ranking and keeps preferences out of descriptions', async t => {
  const { infer, requests } = stubInference(t,
    response('{"recommendations":[{"id":"2"},{"id":"1"}]}'),
    response('SLO notes'), response('IAM notes'));
  const digest = await generateRecommendations({ articles, config, infer, now });
  assert.equal(digest.count, 2);
  assert.equal(digest.diagnostics.bedrock.selection.calls, 1);
  assert.equal(digest.diagnostics.bedrock.descriptions.calls, 2);
  assert.equal(digest.diagnostics.bedrock.descriptions.inputTokens, 40);
  assert.equal(digest.diagnostics.bedrock.descriptions.outputTokens, 10);
  assert.equal(digest.diagnostics.bedrock.descriptions.stopReasons.end_turn, 2);
  assert.match(digest.xml, /SLO notes.*IAM notes/);
  assert.match(digest.xml, /xmlns:dc="http:\/\/purl\.org\/dc\/elements\/1\.1\/"/);
  assert.match(digest.xml, /<description>IAM notes<\/description><dc:source>AWS &amp; IAM<\/dc:source>/);
  assert.equal(digest.xml.match(/<dc:source>/g)?.length, 1);
  assert.doesNotMatch(digest.xml, /private test preference|excluded reasoning/);
  const [selection, ...descriptions] = requests();
  assert.match(selection.system[0].text, /JSON/);
  assert.deepEqual(descriptions.map(request => JSON.parse(request.messages[0].content[0].text).title), ['SLO tooling', 'IAM release']);
  assert.ok(descriptions.every(request => request.outputConfig === undefined));
  assert.equal(JSON.parse(selection.messages[0].content[0].text).selectionPrompt, config.selectionPrompt);
  assert.doesNotMatch(JSON.stringify(descriptions), /private test preference/);
});

test('gpt-oss switches only the stage whose output fails and preserves its instructions', async t => {
  const { infer, requests } = stubInference(t,
    response('{"recommendations":[{"id":"99"}]}'),
    response('1'),
    response('', 'max_tokens'),
    response('IAM notes'));
  const selectionPrompt = 'private test preference\nPrefer operational examples.\nDeprioritize product launches.';
  const descriptionInstructions = 'Use a concise, neutral tone.';
  const digest = await generateRecommendations({
    articles, config: { ...config, selectionPrompt, descriptionInstructions }, infer, now,
  });
  assert.equal(digest.count, 1);
  assert.match(digest.xml, /IAM notes/);
  assert.doesNotMatch(digest.xml, /wrong article/);
  assert.deepEqual(digest.diagnostics.selection, { candidateCount: 2, limit: 2, selectedCount: 1, jsonRetries: 0, textFallbacks: 1 });
  assert.deepEqual(digest.diagnostics.descriptions, { retries: 1, failures: 0 });
  const [selectionJson, selectionText, descriptionsJson, descriptionText] = requests();
  assert.match(selectionJson.system[0].text, /JSON/);
  assert.match(selectionText.system[0].text, /NONE/);
  assert.match(descriptionsJson.system[0].text, /JSON/);
  assert.equal(descriptionText.inferenceConfig.maxTokens, 4096);
  for (const request of [selectionJson, selectionText]) {
    assert.equal(JSON.parse(request.messages[0].content[0].text).selectionPrompt, selectionPrompt);
    assert.ok(!JSON.stringify(request).includes(descriptionInstructions));
  }
  for (const request of [descriptionsJson, descriptionText]) {
    assert.ok(request.system[0].text.includes(descriptionInstructions));
    assert.ok(!JSON.stringify(request).includes('Prefer operational examples.'));
    assert.ok(!JSON.stringify(request).includes(config.selectionPrompt));
  }
  assert.deepEqual(Object.keys(JSON.parse(descriptionText.messages[0].content[0].text)), ['title', 'excerpt', 'evidenceType']);
});

test('custom descriptions preserve their line breaks with and without retry', async t => {
  const reason = '概要：IAMの更新\n読んで分かること：権限の設定\nおすすめ理由：AWS運用に役立つ';
  const descriptionInstructions = '概要、読んで分かること、おすすめ理由を改行して書いてください。';
  for (const retry of [false, true]) {
    await t.test(retry ? 'retry' : 'first response', async t => {
      const replies = retry
        ? [response('', 'max_tokens'), response(reason)]
        : [response(reason)];
      const { infer, requests } = stubInference(t, response('{"recommendations":[{"id":"1"}]}'), ...replies);
      const { xml } = await generateRecommendations({
        articles, config: { ...config, descriptionInstructions }, infer, now,
      });
      assert.ok(xml.includes('<description>' + reason + '</description>'));
      for (const request of requests().slice(1)) {
        const instructions = request.system[0].text;
        assert.ok(instructions.includes(descriptionInstructions));
        assert.doesNotMatch(instructions, /一文|一行/);
      }
    });
  }
});

test('an empty JSON selection skips description generation', async t => {
  const { infer, requests } = stubInference(t, response('{"recommendations":[]}'));
  const digest = await generateRecommendations({ articles, config, infer, now });
  assert.equal(digest.count, 0);
  assert.doesNotMatch(digest.xml, /<item>/);
  assert.equal(requests().length, 1);
});

test('the configured candidate limit keeps the newest articles and both output formats enforce the selection limit', async t => {
  const { infer, requests } = stubInference(t,
    response('{"recommendations":[{"id":"1"},{"id":"2"}]}'),
    response('1,2'),
    response('1,2'));
  await assert.rejects(generateRecommendations({
    articles: [{ ...articles[0], title: 'older article', published: now - 3000, url: 'https://example.test/older' }, ...articles],
    config: { ...config, maxCandidates: 2, maxRecommendations: 1 },
    infer,
    now,
  }), /Expected at most 1/);
  for (const request of requests()) {
    assert.match(request.system[0].text, /0〜1件/);
    const { candidates } = JSON.parse(request.messages[0].content[0].text);
    assert.deepEqual(candidates.map(article => article.title), ['IAM release', 'SLO tooling']);
  }
});

test('the text fallback can select more than three articles when configured', async t => {
  const input = Array.from({ length: 4 }, (_, index) => ({
    ...articles[0], url: `https://example.test/${index}`, published: now - index,
  }));
  const descriptions = input.map(() => response('Article notes'));
  const { infer, requests } = stubInference(t,
    response('not JSON'),
    response('4,3,2,1'),
    ...descriptions);
  const digest = await generateRecommendations({
    articles: input, config: { ...config, maxRecommendations: 5 }, infer, now,
  });
  assert.equal(digest.count, 4);
  const [selectionJson, selectionText] = requests();
  assert.match(selectionJson.system[0].text, /0〜4件/);
  assert.match(selectionText.system[0].text, /0〜4件/);
});

test('old and future articles are ignored and duplicate URLs appear once', async t => {
  const { infer, requests } = stubInference(t, response('{"recommendations":[]}'));
  await generateRecommendations({ config, infer, now, articles: [
    articles[0],
    { ...articles[0], title: 'duplicate', published: now - 2000 },
    { ...articles[1], published: now - 86_400_001 },
    { ...articles[1], published: now + 1 },
  ] });
  const [selection] = requests();
  const { candidates } = JSON.parse(selection.messages[0].content[0].text);
  assert.deepEqual(candidates.map(({ id, title }) => ({ id, title })), [{ id: '1', title: 'IAM release' }]);
});

test('candidates with distinct keys can share a link without exposing links or keys to inference', async t => {
  const { infer, requests } = stubInference(t, response('{"recommendations":[]}'));
  await generateRecommendations({ config, infer, now, articles: [
    { ...articles[0], entryKey: 'release-one' },
    { ...articles[0], entryKey: 'release-two', title: 'Second update' },
    { ...articles[0], entryKey: 'release-one', title: 'Duplicate', published: now - 2000 },
  ] });
  const [selection] = requests();
  const { candidates } = JSON.parse(selection.messages[0].content[0].text);
  assert.deepEqual(candidates.map(({ id, title }) => ({ id, title })), [
    { id: '1', title: 'IAM release' },
    { id: '2', title: 'Second update' },
  ]);
  assert.ok(candidates.every(article => !('entryKey' in article) && !('url' in article)));
});

test('guardrail stops fail without trying another output format', async t => {
  const { infer, requests } = stubInference(t, response('', 'guardrail_intervened'));
  await assert.rejects(generateRecommendations({ articles, config, infer, now }), /guardrail_intervened/);
  assert.equal(requests().length, 1);
});

test('other models keep structured output and retry a truncated response', async t => {
  const { infer, requests } = stubInference(t, response('{"recommendations":', 'max_tokens'),
    response('{"recommendations":[{"id":"1"}]}'),
    response('IAM notes'));
  const digest = await generateRecommendations({
    articles, config: { ...config, modelId: 'us.openai.gpt-6-luna' }, infer, now,
  });
  assert.equal(digest.count, 1);
  const calls = requests();
  assert.deepEqual(digest.diagnostics.selection, { candidateCount: 2, limit: 2, selectedCount: 1, jsonRetries: 1, textFallbacks: 0 });
  assert.deepEqual(calls.map(request => request.inferenceConfig.maxTokens), [2048, 4096, 2048]);
  assert.ok(calls.slice(0, 2).every(request => request.outputConfig.textFormat.type === 'json_schema'));
  assert.equal(calls[2].outputConfig, undefined);
});

test('limits parallel summaries to four and publishes successful summaries in selection order', async () => {
  const input = Array.from({ length: 5 }, (_, index) => ({
    ...articles[0], title: 'Article ' + index, url: 'https://example.test/' + index, published: now - index,
  }));
  let inFlight = 0;
  let peak = 0;
  const infer = async request => {
    const data = JSON.parse(request.messages[0].content[0].text);
    if (data.candidates) return response('{"recommendations":[{"id":"5"},{"id":"4"},{"id":"3"},{"id":"2"},{"id":"1"}]}');
    peak = Math.max(peak, ++inFlight);
    await new Promise(resolve => setImmediate(resolve));
    inFlight--;
    return data.title === 'Article 3' ? response('', 'guardrail_intervened') : response(data.title + ' notes');
  };
  const digest = await generateRecommendations({
    articles: input, config: { ...config, maxRecommendations: 5 }, infer, now,
  });
  assert.equal(peak, 4);
  assert.equal(digest.count, 4);
  assert.equal(digest.diagnostics.descriptions.failures, 1);
  assert.match(digest.xml, /Article 4 notes.*Article 2 notes.*Article 1 notes.*Article 0 notes/);
});

test('logs a failed body fetch and still publishes the summary generated from the RSS excerpt', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'digest-fallback-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'sre'));
  await writeFile(join(directory, 'sre/body.mjs'),
    "export function readBody() { throw Error('private upstream details'); }");
  const warn = t.mock.method(console, 'warn', () => {});
  const { infer, requests } = stubInference(t,
    response('{"recommendations":[{"id":"1"}]}'), response('IAM notes'));

  const digest = await generateRecommendations({
    articles: [{ ...articles[0], feedId: 'sre' }], config, infer, now, bodyDirectory: directory,
  });

  const description = requests()[1];
  assert.equal(JSON.parse(description.messages[0].content[0].text).excerpt, articles[0].excerpt);
  assert.equal(JSON.parse(description.messages[0].content[0].text).evidenceType, 'feed');
  assert.match(description.system[0].text, /RSS\/Atomのタイトルとフィード抜粋のみ/);
  assert.match(digest.xml, /<fr:evidence>feed<\/fr:evidence>/);
  assert.equal(digest.count, 1);
  assert.match(digest.xml, /IAM notes/);
  assert.equal(digest.diagnostics.feeds.sre.failed, 1);
  const [message, { elapsedMs, ...details }] = warn.mock.calls[0].arguments;
  assert.equal(message, 'Article body unavailable; using RSS excerpt');
  assert.ok(elapsedMs >= 0);
  assert.deepEqual(details, { feedId: 'sre', stage: 'feed-body-loader', timeoutMs: 10_000 });
});

test('previously recommended candidates are excluded before the candidate cap and all-seen inputs spend no inference tokens', async t => {
  const first = stubInference(t, response('{"recommendations":[{"id":"1"}]}'), response('First digest'));
  const old = await generateRecommendations({ articles, config, infer: first.infer, now: now - 500 });
  first.requests();
  const previousXml = mergeDigestHistory(undefined, old.xml, 7);
  const second = stubInference(t, response('{"recommendations":[{"id":"1"}]}'), response('Second digest'));
  const digest = await generateRecommendations({
    articles, previousXml, config: { ...config, maxCandidates: 1 }, infer: second.infer, now,
  });
  const [selection] = second.requests();
  assert.deepEqual(JSON.parse(selection.messages[0].content[0].text).candidates.map(a => a.title), ['SLO tooling']);
  assert.equal(digest.diagnostics.candidateFeeds['(unknown)'].alreadyRecommended, 1);
  const merged = mergeDigestHistory(previousXml, digest.xml, 7);
  const third = stubInference(t);
  const empty = await generateRecommendations({ articles, previousXml: merged, config, infer: third.infer, now: now + 1000 });
  assert.equal(empty.count, 0);
  assert.equal(third.requests().length, 0);
});

test('uses body-specific instructions when a body loader succeeds', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'digest-body-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'sre'));
  await writeFile(join(directory, 'sre/body.mjs'), "export function readBody() { return 'Actual extracted article'; }");
  const { infer, requests } = stubInference(t, response('{"recommendations":[{"id":"1"}]}'), response('Summary'));
  const { xml } = await generateRecommendations({
    articles: [{ ...articles[0], feedId: 'sre' }], config, infer, now, bodyDirectory: directory,
  });
  const description = requests()[1];
  assert.deepEqual(JSON.parse(description.messages[0].content[0].text), {
    title: articles[0].title, excerpt: 'Actual extracted article', evidenceType: 'body',
  });
  assert.match(description.system[0].text, /取得した記事本文の抽出テキスト/);
  assert.match(xml, /<fr:evidence>body<\/fr:evidence>/);
});

test('gpt-oss-120b uses the same validated selection fallback as 20b', async t => {
  const { infer, requests } = stubInference(t, response('not JSON'), response('1'), response('Summary'));
  const digest = await generateRecommendations({
    articles, config: { ...config, modelId: 'openai.gpt-oss-120b-1:0' }, infer, now,
  });
  assert.equal(digest.count, 1);
  assert.equal(digest.diagnostics.selection.textFallbacks, 1);
  assert.ok(requests().every(request => request.modelId === 'openai.gpt-oss-120b-1:0' && !request.outputConfig));
});

test('Gemma selection validates JSON and retries with the ID list without requiring schema support', async t => {
  const { infer, requests } = stubInference(t, response('not JSON'), response('1'), response('Gemma summary'));
  const digest = await generateRecommendations({
    articles, config: { ...config, modelId: 'google.gemma-4-31b' }, infer, now,
  });
  assert.equal(digest.count, 1);
  assert.equal(digest.diagnostics.selection.textFallbacks, 1);
  assert.ok(requests().every(request => request.modelId === 'google.gemma-4-31b' && !request.outputConfig));
});
