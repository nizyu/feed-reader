import { ConverseCommand } from '@aws-sdk/client-bedrock-runtime';

export function sendRecommendationRequest(client, request, timeoutMs) {
  return client.send(new ConverseCommand(request), { abortSignal: AbortSignal.timeout(timeoutMs) });
}
