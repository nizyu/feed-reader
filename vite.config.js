import { readFile } from 'node:fs/promises';
import { defineConfig } from 'vite';
import { feedApi } from './server/routes.mjs';

const configFile = new URL('./public/feeds.json', import.meta.url);
const dailyFile = new URL('./.reader/daily.xml', import.meta.url);
const dailyUrl = '/summaries/daily.xml';

function installApi(server) {
  server.middlewares.use(feedApi(configFile));
}

function installDailyFeed(server) {
  server.middlewares.use(async (req, res, next) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET' || !['/feeds.json', dailyUrl].includes(pathname)) return next();
    let xml;
    try {
      xml = await readFile(dailyFile);
    } catch (error) {
      if (error.code !== 'ENOENT') return next(error);
      if (pathname === dailyUrl) return res.writeHead(404).end();
      return next();
    }
    if (pathname === dailyUrl) {
      return res.writeHead(200, { 'Content-Type': 'application/rss+xml', 'Cache-Control': 'no-store' }).end(xml);
    }
    try {
      const feeds = JSON.parse(await readFile(configFile, 'utf8'));
      if (!feeds.some(feed => feed.url === dailyUrl)) {
        feeds.unshift({ name: '今日のおすすめ', url: dailyUrl, showDescription: true });
      }
      return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(feeds));
    } catch (error) {
      return next(error);
    }
  });
}

export default defineConfig({
  server: {
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.reader/**'],
    },
  },
  plugins: [{
    name: 'feed-api',
    configureServer(server) {
      installDailyFeed(server);
      installApi(server);
    },
    configurePreviewServer: installApi,
  }],
});
