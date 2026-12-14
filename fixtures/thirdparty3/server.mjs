// Reviewer-3 fixture server. Every *.test host resolves to 127.0.0.1 in the test browser.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function svg(w, h, label, bg) {
  const hue = [...label].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  const fill = bg ? `#${bg}` : `hsl(${hue} 30% 70%)`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="${fill}"/><text x="50%" y="50%" font-family="sans-serif" font-size="${Math.max(9, Math.min(w, h) / 7)}" fill="#111" fill-opacity=".6" text-anchor="middle" dominant-baseline="middle">${esc(label)}</text></svg>`;
}

function adCreative(q, port) {
  const brand = q.get('brand') || 'Brand';
  const host = q.get('host') || 'brand-shop.test';
  const text = q.get('text') || 'Discover the new collection';
  return `<!doctype html><meta charset=utf-8><style>html,body{margin:0;height:100%;font-family:Arial}a{display:flex;flex-direction:column;justify-content:center;gap:6px;height:100%;padding:12px;box-sizing:border-box;color:#fff;text-decoration:none;background:linear-gradient(135deg,#${esc(q.get('c') || '8a2be2')},#222)}b{font-size:20px}i{font-style:normal;background:#fff;color:#111;padding:4px 8px;border-radius:3px;align-self:flex-start;font-size:12px}</style><a target=_blank href="http://${esc(host)}:${port}/land?cid=991"><b>${esc(brand)}</b><span>${esc(text)}</span><i>Shop now</i></a>`;
}

function widget(q) {
  const kind = q.get('kind') || 'chart';
  const body = {
    map: '<div style="background:#cfe3c8;height:100%;display:grid;place-items:center">🗺 Map — 12 High Street<br><button>+</button><button>−</button></div>',
    video: '<div style="background:#000;color:#fff;height:100%;display:grid;place-items:center">▶ Trailer (2:31)</div>',
    chart: '<svg width="100%" height="100%" viewBox="0 0 300 200"><polyline fill="none" stroke="#06c" stroke-width="3" points="0,150 50,120 100,130 150,80 200,90 250,40 300,60"/><text x="10" y="20" font-size="12">Rainfall, mm</text></svg>',
    pay: '<form style="padding:6px"><input placeholder="Card number" style="width:60%"><input placeholder="MM/YY" style="width:25%"></form>',
    chat: '<div style="background:#fff;height:100%;border:1px solid #ccc"><div style="background:#0a5;color:#fff;padding:8px">Chat with us</div><p style="padding:8px">Hi! How can we help?</p><input placeholder="Type a message"></div>',
    code: '<pre style="margin:0;padding:10px;background:#1e1e1e;color:#9cdcfe;height:100%">const x = 1;\nconsole.log(x);</pre>',
    social: '<div style="padding:10px;border:1px solid #ddd;font:14px sans-serif"><b>@gardener</b><p>First tomatoes of the season!</p><small>12:01 · 4 May</small></div>',
    calendar: '<div style="padding:10px;font:14px sans-serif">Pick a time<br><button>09:00</button> <button>10:30</button> <button>14:00</button></div>',
    captcha: '<div style="padding:10px;font:14px sans-serif;border:1px solid #ccc"><input type=checkbox> I am not a robot</div>',
    converter: '<div style="padding:10px;font:14px sans-serif">EUR → USD<br><input value="100"> = 108.20</div>',
    poll: '<div style="padding:10px;font:14px sans-serif">Poll: best season?<br><button>Spring</button><button>Autumn</button></div>',
    donate: '<div style="padding:10px;font:14px sans-serif;background:#fff7d6;height:100%">Support us — every gift helps.<br><a href="/land" target=_top>Give £5</a></div>',
    blank: '',
  }[kind] ?? '';
  return `<!doctype html><meta charset=utf-8><title>${esc(q.get('title') || '')}</title><body style="margin:0;height:100vh;font:14px sans-serif">${body}</body>`;
}

export function startServer(port = 0) {
  const server = http.createServer(async (req, res) => {
    const p = server.address().port;
    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      const html = (s) => (res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }), res.end(s));
      if (url.pathname === '/ad') return html(adCreative(url.searchParams, p));
      if (url.pathname === '/widget') return html(widget(url.searchParams));
      if (url.pathname === '/land') return html(`<!doctype html><title>${esc(url.hostname)}</title><h1>${esc(url.hostname)}</h1><p>Landing page for ${esc(url.search)}</p>`);
      const im = /^\/img\/(\d+)x(\d+)\/([^/]+)\.svg$/.exec(url.pathname);
      if (im) {
        res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'max-age=600' });
        return res.end(svg(+im[1], +im[2], decodeURIComponent(im[3]), url.searchParams.get('bg')));
      }
      let file = url.pathname;
      if (/^\/spa(\/|$)/.test(file)) file = '/pages/spa.html';
      if (/^\/any\//.test(file)) file = '/pages/' + file.slice(5); // any path depth → page
      file = path.normalize(file).replace(/^(\.\.[/\\])+/, '');
      const full = path.join(dir, file);
      if (!full.startsWith(dir)) throw new Error('bad path');
      let body = await readFile(full, 'utf8');
      body = body.replaceAll('{{PORT}}', String(p)).replace('/*BASE*/', await readFile(path.join(dir, 'pages/base.css.inc'), 'utf8'));
      return html(body);
    } catch (e) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found: ' + url.pathname);
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { port } = await startServer(Number(process.env.PORT || 4390));
  console.log('listening', port);
}
