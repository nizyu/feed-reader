import { ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { SignatureV4 } from '@smithy/signature-v4';
import { HttpRequest } from '@smithy/core/protocols';
import { Sha256Node } from '@smithy/core/checksum';

export const gemma4 = 'google.gemma-4-31b';

const gemmaRegions = new Set(['us-east-1', 'us-east-2', 'us-west-2', 'eu-central-1']);

export async function sendMantleRecommendationRequest(client, request, timeoutMs, fetcher = fetch) {
  if (request.modelId !== gemma4 || request.outputConfig) throw new Error('Unsupported Mantle inference request.');
  const region = await client.config.region();
  if (!gemmaRegions.has(region)) throw new Error('Unsupported Gemma inference region.');
  const hostname = `bedrock-mantle.${region}.api.aws`;
  const path = '/openai/v1/chat/completions';
  const body = JSON.stringify({
    model: request.modelId,
    messages: [
      ...request.system.map(block => ({ role: 'system', content: block.text })),
      ...request.messages.map(message => ({
        role: message.role, content: message.content.map(block => block.text).join(''),
      })),
    ],
    max_completion_tokens: request.inferenceConfig.maxTokens,
  });
  const signer = new SignatureV4({
    region, service: 'bedrock-mantle', credentials: client.config.credentials, sha256: Sha256Node,
  });
  const signed = await signer.sign(new HttpRequest({
    protocol: 'https:', hostname, path, method: 'POST',
    headers: { host: hostname, 'content-type': 'application/json' }, body,
  }));
  const res = await fetcher(`https://${hostname}${path}`, {
    method: 'POST', headers: signed.headers, body: signed.body,
    signal: AbortSignal.timeout(timeoutMs), redirect: 'error',
  });
  const metadata = {
    httpStatusCode: res.status, requestId: res.headers.get('x-amzn-requestid') ?? res.headers.get('x-request-id') ?? undefined,
  };
  if (!res.ok) {
    // Never include response bodies, prompts or credentials in logs.
    const error = new Error(`Mantle inference failed (HTTP ${res.status})`);
    error.name = res.status === 403 ? 'AccessDeniedException' : 'MantleInferenceError';
    error.$metadata = metadata;
    await res.body?.cancel();
    throw error;
  }
  const result = await res.json().catch(() => { throw new Error('Invalid Mantle response JSON.'); });
  const choice = result?.choices?.[0];
  // Normalize to the existing Converse result contract, preserving the validation/retry logic.
  const stopReason = { stop: 'end_turn', length: 'max_tokens', content_filter: 'guardrail_intervened' }[choice?.finish_reason]
    ?? 'unknown';
  return {
    stopReason, $metadata: metadata,
    output: { message: { content: [{ text: typeof choice?.message?.content === 'string' ? choice.message.content : '' }] } },
    usage: { inputTokens: result?.usage?.prompt_tokens ?? 0, outputTokens: result?.usage?.completion_tokens ?? 0 },
  };
}

export function sendRecommendationRequest(client, request, timeoutMs) {
  if (request.modelId === gemma4) return sendMantleRecommendationRequest(client, request, timeoutMs);
  return client.send(new ConverseCommand(request), { abortSignal: AbortSignal.timeout(timeoutMs) });
}
