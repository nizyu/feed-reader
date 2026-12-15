import { ConverseCommand, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';

export async function sendRecommendationRequest(client, request) {
  const options = { abortSignal: AbortSignal.timeout(150_000) };
  if (request.modelId !== 'openai.gpt-oss-20b-1:0') {
    return client.send(new ConverseCommand(request), options);
  }

  // Bedrock's native open-weight API takes the JSON schema in response_format.
  const { name, schema } = request.outputConfig.textFormat.structure.jsonSchema;
  const response = await client.send(new InvokeModelCommand({
    modelId: request.modelId,
    contentType: 'application/json',
    accept: 'application/json',
    body: JSON.stringify({
      messages: [
        { role: 'system', content: request.system[0].text },
        { role: 'user', content: request.messages[0].content[0].text },
      ],
      max_completion_tokens: request.inferenceConfig.maxTokens,
      response_format: { type: 'json_schema', json_schema: { name, schema: JSON.parse(schema) } },
    }),
  }), options);

  let choice;
  try {
    choice = JSON.parse(new TextDecoder().decode(response.body)).choices?.[0];
  } catch {
    const id = response.$metadata?.requestId;
    throw new Error(`Bedrock InvokeModel returned an invalid response envelope${id ? ` (request ID: ${id})` : ''}.`);
  }

  const reason = choice?.finish_reason;
  return {
    output: { message: { content: [{ text: choice?.message?.content }] } },
    stopReason: { stop: 'end_turn', length: 'max_tokens' }[reason] ?? reason,
    $metadata: response.$metadata,
  };
}
