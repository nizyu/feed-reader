import { defineConfig } from 'vite';
import { feedApi } from './server/routes.mjs';

function installApi(server) {
  server.middlewares.use(feedApi(new URL('./public/feeds.json', import.meta.url)));
}

export default defineConfig({
  plugins: [{ name: 'feed-api', configureServer: installApi, configurePreviewServer: installApi }],
});
