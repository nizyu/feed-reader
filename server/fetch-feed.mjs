export async function fetchFeed(url) {
  const upstream = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!upstream.ok) throw new Error('upstream error');
  const chunks = [];
  let size = 0;
  for await (const chunk of upstream.body) {
    size += chunk.length;
    if (size > 2_000_000) throw new Error('feed too large');
    chunks.push(chunk);
  }
  return { url: upstream.url, body: Buffer.concat(chunks) };
}
