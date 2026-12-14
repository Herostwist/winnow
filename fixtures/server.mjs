// Static server for the synthetic fixture sites.
//
// Every *.test hostname resolves to 127.0.0.1 in tests (Chromium flag
// --host-resolver-rules), so one server plays many "sites": the page host and
// the ad hosts differ, which is what makes frames and links "off-site".
//
// Routes
//   /<page>.html                     fixture pages ({{PORT}} is substituted)
//   /ads/creative.html?w&h&brand&…   an ad creative (rendered inside iframes)
//   /img/<w>x<h>/<label>.svg         placeholder images
//   /assets/*                        shared CSS/JS
//   /frame?t&bg                      a plain frame (third-party pages)
//   /img?w&h&t&bg                    placeholder image (reviewer-2 pages, fixtures/thirdparty2)
//   /go, /landing                    a landing page
//   /app/<route>                     the reviewer-2 single-page app (fixtures/thirdparty2/spa.html)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.pdf': 'application/pdf' };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function placeholder(w, h, label, bg) {
  const hue = [...label].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  const fill = bg ? `#${bg}` : `hsl(${hue} 35% 72%)`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="${fill}"/><text x="50%" y="50%" font-family="sans-serif" font-size="${Math.max(10, Math.min(w, h) / 8)}" fill="#1d2622" fill-opacity=".55" text-anchor="middle" dominant-baseline="middle">${esc(label)}</text></svg>`;
}

function creative(q, port) {
  const w = Number(q.get('w') || 300);
  const h = Number(q.get('h') || 250);
  const brand = q.get('brand') || 'Brand';
  const text = q.get('text') || 'Discover more';
  const cta = q.get('cta') || 'Learn more';
  const host = q.get('host') || 'brand.test';
  const color = q.get('c') || '2d5bd7';
  const wide = w / h > 3;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;height:100%;font-family:Helvetica,Arial,sans-serif}
  a{display:flex;${wide ? 'flex-direction:row;align-items:center;gap:14px;padding:0 16px' : 'flex-direction:column;justify-content:center;gap:8px;padding:16px'};box-sizing:border-box;height:100%;text-decoration:none;color:#fff;background:linear-gradient(135deg,#${color},#111)}
  b{font-size:${wide ? 18 : 22}px} span{font-size:13px;opacity:.9} i{font-style:normal;background:#fff;color:#111;border-radius:4px;padding:6px 10px;font-size:12px;font-weight:700;align-self:${wide ? 'center' : 'flex-start'}}
  .adchoices{position:absolute;top:2px;right:2px;font-size:9px;color:#fff;opacity:.7}
  </style></head><body><a href="http://${esc(host)}:${port}/landing?utm_source=display&amp;utm_campaign=q4&amp;click_id=8812736" target="_blank"><b>${esc(brand)}</b><span>${esc(text)}</span><i>${esc(cta)}</i></a><div class="adchoices">AdChoices ▷</div></body></html>`;
}

export function startFixtureServer(port = 0) {
  const server = http.createServer(async (req, res) => {
    const actualPort = server.address().port;
    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      if (url.pathname === '/ads/creative.html') {
        res.writeHead(200, { 'content-type': TYPES['.html'] });
        return res.end(creative(url.searchParams, actualPort));
      }
      const img = /^\/img\/(\d+)x(\d+)\/([^/]+)\.svg$/.exec(url.pathname);
      if (img) {
        res.writeHead(200, { 'content-type': TYPES['.svg'], 'cache-control': 'max-age=3600' });
        return res.end(placeholder(Number(img[1]), Number(img[2]), decodeURIComponent(img[3]), url.searchParams.get('bg')));
      }
      // Third-party pages (fixtures/thirdparty): a frame showing a caption on a colour.
      if (url.pathname === '/frame') {
        res.writeHead(200, { 'content-type': TYPES['.html'] });
        return res.end(`<!doctype html><meta charset=utf-8><body style="margin:0;font:14px sans-serif;background:${esc(url.searchParams.get('bg') || '#223')};color:#fff;display:grid;place-items:center;height:100vh"><div>${esc(url.searchParams.get('t') || 'frame')}</div></body>`);
      }
      if (url.pathname === '/img') {
        const q = url.searchParams;
        res.writeHead(200, { 'content-type': TYPES['.svg'], 'cache-control': 'max-age=3600' });
        return res.end(placeholder(Number(q.get('w') || 300), Number(q.get('h') || 200), q.get('t') || '', q.get('bg')));
      }
      // An artificially slow page (round 5, popup feedback): the head and a first story arrive at
      // once, the rest of the HTML only after ?stall= ms, so the document stays loading.
      if (url.pathname === '/slowpage') {
        const stall = Math.min(20000, Number(url.searchParams.get('stall') || 4000));
        res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store' });
        res.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Slow page</title></head><body><article id="s1"><h2>Harbour works start</h2><p>${'The council approved the plan after a long debate. '.repeat(6)}</p></article>`);
        const t = setTimeout(() => res.end(`<div id="ad" style="width:300px;padding:10px;border:1px solid #ccc"><span>Sponsored</span><a href="http://www.brand.test:${actualPort}/go"><img src="/img/280x160/Brand.svg" width="280" height="160" alt=""></a><a href="http://www.brand.test:${actualPort}/go">Winter coats – 30% off this week only</a></div><article id="s2"><h2>Library reopens</h2><p>${'Readers return to the refurbished building. '.repeat(6)}</p></article></body></html>`), stall);
        req.on('close', () => clearTimeout(t));
        return;
      }
      if (url.pathname === '/landing' || url.pathname === '/go') {
        res.writeHead(200, { 'content-type': TYPES['.html'] });
        return res.end(`<!doctype html><title>${esc(url.hostname)}</title><h1>${esc(url.hostname)}</h1><p>Landing page.</p>`);
      }
      let p = url.pathname === '/' ? '/index.html' : url.pathname;
      if (/^\/app(\/|$)/.test(p)) p = '/thirdparty2/spa.html'; // client-side routes
      p = path.normalize(p).replace(/^(\.\.[/\\])+/, '');
      const file = path.join(dir, p);
      if (!file.startsWith(dir)) throw new Error('bad path');
      let body = await readFile(file);
      const type = TYPES[path.extname(file)] || 'application/octet-stream';
      if (type.startsWith('text/html') || type === 'text/javascript') body = body.toString('utf8').replaceAll('{{PORT}}', String(actualPort));
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
      // Deliver only two complete product cards until the first paint.
      // At this point the grid has too few peers for a repeated-item match.
      if (/^\/real7\/shop-results(?:-ja)?\.html$/.test(p) && url.searchParams.has('splitCarousel')) {
        // One product has arrived. The rest of the list is still in flight.
        const list = body.indexOf('<ol', body.indexOf('data-t="cfv'));
        const first = body.indexOf('<li ', list);
        const second = body.indexOf('<li ', first + 1);
        if (list >= 0 && first > list && second > first) {
          res.write(body.slice(0, second));
          const timer = setTimeout(() => res.end(body.slice(second)), 1250);
          res.once('close', () => clearTimeout(timer));
          return;
        }
      }
      if (p === '/real7/shop-results.html' && url.searchParams.has('splitGrid')) {
        const split = body.lastIndexOf('<div ', body.indexOf('data-t="card5"'));
        if (split > 0) {
          res.write(body.slice(0, split));
          const timer = setTimeout(() => res.end(body.slice(split)), 1100);
          res.once('close', () => clearTimeout(timer));
          return;
        }
      }
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const port = Number(process.env.PORT || 4180);
  await startFixtureServer(port);
  console.log(`fixtures on http://127.0.0.1:${port}/ — in Chromium use --host-resolver-rules="MAP *.test 127.0.0.1" and open e.g. http://dailyherald.test:${port}/news.html`);
}
