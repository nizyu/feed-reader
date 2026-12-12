import { readFile } from 'node:fs/promises';
import { createStaticHandler } from 'react-router';

export function feedApi(configFile) {
  const routes = createStaticHandler([{
    id: 'feed',
    path: '/api/feeds/:id',
    async loader({ params }) {
      const feeds = JSON.parse(await readFile(configFile, 'utf8'));
      const feed = feeds.find(entry => entry.id === params.id);
      if (!feed || !/^https?:\/\//.test(feed.url)) {
        return new Response(null, { status: 404 });
      }
      try {
        const upstream = await fetch(feed.url, { signal: AbortSignal.timeout(8000) });
        if (!upstream.ok) throw new Error('upstream error');
        const chunks = [];
        let size = 0;
        for await (const chunk of upstream.body) {
          size += chunk.length;
          if (size > 2_000_000) throw new Error('feed too large');
          chunks.push(chunk);
        }
        return new Response(Buffer.concat(chunks), {
          headers: {
            'Content-Type': 'application/xml',
            'Content-Location': upstream.url,
            'Cache-Control': 'max-age=0, s-maxage=300',
          },
        });
      } catch {
        return new Response(null, { status: 502 });
      }
    },
  }]);
  return async (req, res, next) => {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return next();
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    try {
      const response = await routes.queryRoute(new Request(url), { routeId: 'feed' });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(req.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      res.writeHead(error.status === 404 || error.status === 403 ? 404 : 500).end();
    }
  };
}
