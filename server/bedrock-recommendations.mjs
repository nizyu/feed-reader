import { ConverseCommand } from '@aws-sdk/client-bedrock-runtime';

export function sendRecommendationRequest(client, request) {
  return client.send(new ConverseCommand(request), { abortSignal: AbortSignal.timeout(150_000) });
}
