import { readFile } from 'node:fs/promises';
import { defineConfig } from 'vite';
import { isSnapshotKey } from './server/snapshots.mjs';
import { dailyFeed, dailyUrl, loadFeeds, publishedFeeds } from './server/feed-config.mjs';

async function serveSnapshots(req, res, next) {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (req.method !== 'GET') return next();
  if (pathname.startsWith('/private/')) return res.writeHead(404).end();
  try {
    if (pathname === '/feeds.json') {
      const feeds = publishedFeeds(await loadFeeds());
      try {
        await readFile('.reader/daily.xml');
        feeds.unshift(dailyFeed);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(feeds));
    }
    if (pathname === dailyUrl || isSnapshotKey(pathname.slice(1))) {
      const file = pathname === dailyUrl ? '.reader/daily.xml' : '.reader/cache' + pathname;
      const xml = await readFile(file);
      return res.writeHead(200, { 'Content-Type': 'application/rss+xml', 'Cache-Control': 'no-store' }).end(xml);
    }
    return next();
  } catch (error) {
    if (error.code === 'ENOENT') return res.writeHead(404).end();
    return next(error);
  }
}

export default defineConfig({
  server: {
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.reader/**'] },
  },
  plugins: [{
    name: 'local-feed-snapshots',
    configureServer(server) { server.middlewares.use(serveSnapshots); },
    configurePreviewServer(server) { server.middlewares.use(serveSnapshots); },
  }],
});
