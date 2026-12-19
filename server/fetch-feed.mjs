export class FeedCollectionError extends Error {
  constructor(stage, reason, details = {}) {
    super(reason);
    this.diagnostic = { stage, reason, ...details };
  }
}

function transferError(error, stage, timeoutMs) {
  if (error instanceof FeedCollectionError) return error;
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return new FeedCollectionError(stage, 'timeout', { timeoutMs });
  }
  const code = error?.cause?.code;
  const networkReasons = {
    ENOTFOUND: 'dns', EAI_AGAIN: 'dns',
    ECONNREFUSED: 'connection-refused', ECONNRESET: 'connection-reset',
    UND_ERR_SOCKET: 'connection-closed', UND_ERR_CONNECT_TIMEOUT: 'connection-timeout',
    CERT_HAS_EXPIRED: 'tls-certificate', DEPTH_ZERO_SELF_SIGNED_CERT: 'tls-certificate',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'tls-certificate', ERR_TLS_CERT_ALTNAME_INVALID: 'tls-certificate',
  };
  return new FeedCollectionError(stage, Object.hasOwn(networkReasons, code) ? networkReasons[code] : 'network-error');
}

export async function fetchFeed(url, { timeoutMs = 8_000, maxResponseBytes = 2_000_000, followRedirects = true, fetcher = fetch } = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  let upstream;
  try {
    upstream = await fetcher(url, { signal, redirect: followRedirects ? 'follow' : 'manual' });
  } catch (error) {
    throw transferError(error, 'request', timeoutMs);
  }
  if (!upstream.ok) {
    const reason = !followRedirects && [301, 302, 303, 307, 308].includes(upstream.status)
      ? 'pagination-redirect' : 'http-status';
    throw new FeedCollectionError('request', reason, { status: upstream.status });
  }
  if (!upstream.body) throw new FeedCollectionError('response-body', 'missing-body', { status: upstream.status });
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of upstream.body) {
      size += chunk.length;
      if (size > maxResponseBytes) {
        throw new FeedCollectionError('response-body', 'size-limit', { bytesRead: size, maxResponseBytes });
      }
      chunks.push(chunk);
    }
  } catch (error) {
    throw transferError(signal.aborted ? signal.reason : error, 'response-body', timeoutMs);
  }
  return { url: upstream.url, body: Buffer.concat(chunks) };
}
