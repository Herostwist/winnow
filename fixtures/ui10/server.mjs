// Serves the round-10 pages: /layout/<name> from layouts.mjs, and any page a test registers.
import http from 'node:http';
import { pageFor } from './layouts.mjs';

export async function serve(pages = {}) {
  const server = http.createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const body = path.startsWith('/layout/') ? pageFor(path.slice(8)) : pages[path];
    res.writeHead(body === undefined ? 404 : 200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end((body ?? '').replaceAll('{{PORT}}', String(server.address().port)));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { port: server.address().port, pages, close: () => server.close() };
}
