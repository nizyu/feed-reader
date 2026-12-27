import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { gemma4, sendMantleRecommendationRequest, sendRecommendationRequest } from '../server/bedrock-recommendations.mjs';

const client = { config: {
  region: async () => 'us-east-1',
  credentials: async () => ({ accessKeyId: 'test-key', secretAccessKey: 'test-secret', sessionToken: 'test-session' }),
} };
const request = {
  modelId: gemma4,
  system: [{ text: 'system instructions' }],
  messages: [{ role: 'user', content: [{ text: 'article data' }] }],
  inferenceConfig: { maxTokens: 2048 },
};
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'x-amzn-requestid': 'req-1', 'content-type': 'application/json' },
});

test('Gemma uses the model-specific Mantle path, SigV4 session credentials and completion token limit', async () => {
  const output = await sendMantleRecommendationRequest(client, request, 1000, async (url, init) => {
    assert.equal(url, 'https://bedrock-mantle.us-east-1.api.aws/openai/v1/chat/completions');
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
    assert.match(init.headers.authorization, /AWS4-HMAC-SHA256 Credential=test-key\/\d+\/us-east-1\/bedrock-mantle\/aws4_request/);
    assert.equal(init.headers['x-amz-security-token'], 'test-session');
    assert.deepEqual(JSON.parse(init.body), {
      model: gemma4, messages: [{ role: 'system', content: 'system instructions' }, { role: 'user', content: 'article data' }],
      max_completion_tokens: 2048,
    });
    return json({
      choices: [{ finish_reason: 'stop', message: { content: 'public summary', reasoning_content: 'private reasoning' } }],
      usage: { prompt_tokens: 12, completion_tokens: 34 },
    });
  });
  assert.deepEqual(output, {
    stopReason: 'end_turn', $metadata: { httpStatusCode: 200, requestId: 'req-1' },
    output: { message: { content: [{ text: 'public summary' }] } },
    usage: { inputTokens: 12, outputTokens: 34 },
  });
});

test('Mantle preserves token limits and guardrail failures for existing validation', async () => {
  for (const [finish_reason, stopReason] of [['length', 'max_tokens'], ['content_filter', 'guardrail_intervened'], ['tool_calls', 'unknown']]) {
    const result = await sendMantleRecommendationRequest(client, request, 1000, async () => json({
      choices: [{ finish_reason, message: { content: 'partial' } }],
    }));
    assert.equal(result.stopReason, stopReason);
  }
});

test('Mantle errors expose metadata but not prompt or response contents', async () => {
  await assert.rejects(sendMantleRecommendationRequest(client, request, 1000, async () =>
    json({ error: { message: 'private details' } }, 403)), error => {
    assert.equal(error.name, 'AccessDeniedException');
    assert.equal(error.$metadata.httpStatusCode, 403);
    assert.doesNotMatch(error.message, /private details|article data|test-secret/);
    return true;
  });
  await assert.rejects(sendMantleRecommendationRequest(client, { ...request, modelId: 'unexpected' }, 1000, assert.fail), /Unsupported Mantle/);
});

test('existing models continue to use the Converse command', async () => {
  const existing = { ...request, modelId: 'openai.gpt-oss-120b-1:0' };
  const result = await sendRecommendationRequest({ send(command, options) {
    assert.ok(command instanceof ConverseCommand);
    assert.deepEqual(command.input, existing);
    assert.ok(options.abortSignal instanceof AbortSignal);
    return 'unchanged';
  } }, existing, 1000);
  assert.equal(result, 'unchanged');
});
