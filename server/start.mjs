import { createServer } from 'node:http';
import { feedApi } from './routes.mjs';

const api = feedApi(new URL('./feeds.json', import.meta.url));
createServer((req, res) => {
  if (req.url === '/health') return res.writeHead(200).end();
  return api(req, res, () => res.writeHead(404).end());
}).listen(Number(process.env.PORT || 8080));
