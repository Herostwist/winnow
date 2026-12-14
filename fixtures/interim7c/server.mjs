// Page server for the fable-interim7c pages (copied from the reviewer's work folder, round 9).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const dir = path.join(path.dirname(new URL(import.meta.url).pathname), 'pages');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export async function serve() {
  const hits = [];
  const server = http.createServer(async (req, res) => {
    const port = server.address().port;
    const url = new URL(req.url, `http://${req.headers.host}`);
    hits.push({ host: req.headers.host, path: url.pathname + url.search, t: Date.now() });
    try {
      const img = /^\/img\/(\d+)x(\d+)\/([^/]+)\.svg$/.exec(url.pathname);
      if (img) {
        const [w, h, label] = [Number(img[1]), Number(img[2]), decodeURIComponent(img[3])];
        const hue = [...label].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
        const delay = Number(url.searchParams.get('delay') || 0);
        if (delay) await new Promise((r) => setTimeout(r, delay));
        res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=3600' });
        return res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="hsl(${hue} 35% 72%)"/><text x="50%" y="50%" font-family="sans-serif" font-size="14" text-anchor="middle">${esc(label)}</text></svg>`);
      }
      if (url.pathname === '/creative') {
        const q = url.searchParams;
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(`<!doctype html><meta charset=utf-8><body style="margin:0;font:16px sans-serif"><a id="adlink" href="http://www.brandshop.test:${port}/landing?click_id=991" target="_blank" style="display:block;height:100vh;background:linear-gradient(135deg,#2d5bd7,#111);color:#fff;padding:16px;box-sizing:border-box;text-decoration:none"><b>${esc(q.get('brand') || 'Northwind Boots')}</b><br>${esc(q.get('text') || 'Winter sale: 40% off. Shop now')}</a><script>window.__fev=[];for(const t of ['click','mousedown','mouseup','pointerdown','pointerup','pointermove','mousemove','mouseover','wheel','keydown','keyup','touchstart','contextmenu','dblclick','auxclick'])addEventListener(t,e=>{window.__fev.push(t)},true);</script></body>`);
      }
      if (url.pathname === '/plainframe') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(`<!doctype html><meta charset=utf-8><body style="margin:0;font:14px sans-serif;padding:10px">${url.searchParams.get('html') || esc(url.searchParams.get('t') || 'frame')}</body>`);
      }
      if (url.pathname === '/landing') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end('<!doctype html><title>Landing</title><h1>Advertiser landing page</h1>');
      }
      // /slow/<file>?stall=ms : the file is sent in parts split at <!--SPLIT-->, with a stall before each later part.
      const slow = /^\/slow\/(.+)$/.exec(url.pathname);
      const file = slow ? slow[1] : url.pathname.startsWith('/app/') ? 'spa.html' : url.pathname.replace(/^\//, '') || 'index.html';
      let body = (await readFile(path.join(dir, path.normalize(file).replace(/^(\.\.[/\\])+/, '')), 'utf8')).replaceAll('{{PORT}}', String(port));
      for (const [k, v] of url.searchParams) body = body.replaceAll(`{{${k}}}`, v);
      const type = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8';
      const headers = { 'content-type': type, 'cache-control': url.searchParams.get('cache') === '1' ? 'max-age=600' : 'no-cache' };
      if (!slow) { res.writeHead(200, headers); return res.end(body); }
      const stall = Number(url.searchParams.get('stall') || 1500);
      const parts = body.split('<!--SPLIT-->');
      res.writeHead(200, headers);
      for (let i = 0; i < parts.length; i++) {
        if (i) await new Promise((r) => setTimeout(r, stall));
        res.write(parts[i]);
      }
      res.end();
    } catch (e) {
      res.writeHead(404); res.end('not found');
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, port: server.address().port, hits, close: () => server.close() };
}
