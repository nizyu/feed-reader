export async function fetchFeed(url, { timeoutMs = 8_000, maxResponseBytes = 2_000_000, followRedirects = true } = {}) {
  const upstream = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: followRedirects ? 'follow' : 'error' });
  if (!upstream.ok) throw new Error('upstream error');
  const chunks = [];
  let size = 0;
  for await (const chunk of upstream.body) {
    size += chunk.length;
    if (size > maxResponseBytes) throw new Error('feed too large');
    chunks.push(chunk);
  }
  return { url: upstream.url, body: Buffer.concat(chunks) };
}
