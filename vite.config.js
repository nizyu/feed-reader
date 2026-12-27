import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { defineConfig, normalizePath } from 'vite';
import { dailyFile, dataDirectory, siteDirectory } from './work-paths.mjs';
import { configUri, readReaderConfig } from './server/reader-config.mjs';
import { normalizeExternalActions } from './external-actions.mjs';
import { isSnapshotKey } from './server/snapshots.mjs';
import { dailyFeed, dailyUrl, loadFeeds, publishedFeeds } from './server/feed-config.mjs';

async function serveSnapshots(req, res, next) {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (req.method !== 'GET') return next();
  if (pathname.startsWith('/private/')) return res.writeHead(404).end();
  try {
    if (pathname === '/external-actions.json') {
      const { externalActions } = await readReaderConfig();
      return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        .end(JSON.stringify(normalizeExternalActions(externalActions)));
    }
    if (pathname === '/feeds.json') {
      const feeds = publishedFeeds(await loadFeeds());
      try {
        await readFile(dailyFile);
        feeds.unshift(dailyFeed);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(feeds));
    }
    if (pathname === dailyUrl || isSnapshotKey(pathname.slice(1))) {
      const file = pathname === dailyUrl ? dailyFile : join(dataDirectory, pathname.slice(1));
      const xml = await readFile(file);
      return res.writeHead(200, { 'Content-Type': 'application/rss+xml', 'Cache-Control': 'no-store' }).end(xml);
    }
    return next();
  } catch (error) {
    if (error.code === 'ENOENT') return res.writeHead(404).end();
    return next(error);
  }
}

function inside(directory, file) {
  const path = relative(directory, file);
  return path === '' || (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep));
}

export default defineConfig(async () => {
  const deny = ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.reader/**', '**/work/**', '**/config.yaml'];
  if (!configUri.startsWith('s3://')) {
    const configured = resolve(configUri);
    const actual = await realpath(configured).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return configured;
    });
    for (const file of new Set([configured, actual])) {
      if ([resolve('public'), siteDirectory].some(dir => inside(dir, file))) {
        throw new Error('Keep the reader configuration outside public/ and work/artifact/site/.');
      }
      deny.push(normalizePath(file).replace(/([*?{}()!+@\[\]])/g, '\\$1'));
    }
  }

  return {
    build: { outDir: siteDirectory, emptyOutDir: true },
    server: { fs: { deny } },
    plugins: [{
      name: 'local-feed-snapshots',
      configureServer(server) { server.middlewares.use(serveSnapshots); },
      configurePreviewServer(server) { server.middlewares.use(serveSnapshots); },
    }],
  };
});
