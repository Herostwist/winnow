// The round-5 independent checker's adversarial pages (fable-check-5, copied unchanged into
// pages/). Every *.test host resolves to 127.0.0.1 in the test browser.
//   node fixtures/thirdparty4/server.mjs [port]      pages at http://fc5.test:<port>/<name>.html
// Ground truth is the JSON block #fc-truth in each page (ids of the real paid placements);
// every other element with an id iNN is content that must stay.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
let PORT = 0;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function svg(w, h, label, hueIn) {
  const hue = hueIn ?? [...label].reduce((a, c) => a + c.charCodeAt(0) * 7, 0) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="hsl(${hue} 32% 72%)"/><circle cx="${w * 0.78}" cy="${h * 0.3}" r="${Math.min(w, h) * 0.18}" fill="hsl(${(hue + 40) % 360} 45% 60%)"/><text x="50%" y="56%" font-family="sans-serif" font-size="${Math.max(9, Math.min(w, h) / 8)}" fill="#111" fill-opacity=".62" text-anchor="middle" dominant-baseline="middle">${esc(label)}</text></svg>`;
}

function creative(q) {
  const brand = q.get('brand') || 'Brand';
  return `<!doctype html><meta charset=utf-8><title>creative</title><style>html,body{margin:0;height:100%;font-family:Arial}a{display:flex;flex-direction:column;justify-content:center;gap:6px;height:100%;padding:12px;box-sizing:border-box;color:#fff;text-decoration:none;background:linear-gradient(135deg,hsl(${Number(q.get('hue') || 260)} 60% 40%),#222)}b{font-size:20px}i{font-style:normal;background:#fff;color:#111;padding:4px 8px;border-radius:3px;align-self:flex-start;font-size:12px}</style><a target=_blank href="http://${esc(q.get('host') || 'brand-landing.test')}:${PORT}/land?c=1"><b>${esc(brand)}</b><span>${esc(q.get('text') || 'See the new range')}</span><i>Shop now</i></a>`;
}

// A same-site or other-site "player" document: a canvas that draws frames, with its own controls.
function playerDoc(q) {
  const ad = q.get('ad') === '1';
  return `<!doctype html><meta charset=utf-8><title>${esc(q.get('title') ?? '')}</title><style>html,body{margin:0;height:100%;background:#000;color:#fff;font:13px system-ui}canvas{width:100%;height:100%;display:block}.bar{position:absolute;left:0;right:0;bottom:0;padding:8px;background:linear-gradient(transparent,#000a);display:flex;gap:10px;align-items:center}.adtag{position:absolute;left:10px;top:10px;background:#f5c518;color:#000;padding:2px 6px;border-radius:3px;font-weight:700}</style><canvas id=c width=640 height=360></canvas>${ad ? '<div class=adtag>Ad</div>' : ''}<div class=bar><button>⏸</button><span>0:42 / 12:10</span></div><script>const c=document.getElementById('c').getContext('2d');let t=0;setInterval(()=>{t++;c.fillStyle='hsl('+(t*3%360)+' 40% 20%)';c.fillRect(0,0,640,360);c.fillStyle='#fff';c.fillText('frame '+t,20,340)},250)</script>`;
}

function handler() {
  return async (req, res) => {
  const u = new URL(req.url, `http://${req.headers.host}`);
  const send = (code, type, body) => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(body);
  };
  try {
    if (u.pathname === '/img') return send(200, 'image/svg+xml', svg(Number(u.searchParams.get('w') || 300), Number(u.searchParams.get('h') || 200), u.searchParams.get('t') || '', u.searchParams.has('hue') ? Number(u.searchParams.get('hue')) : undefined));
    if (u.pathname === '/creative') return send(200, 'text/html; charset=utf-8', creative(u.searchParams));
    if (u.pathname === '/playerdoc') return send(200, 'text/html; charset=utf-8', playerDoc(u.searchParams));
    if (u.pathname.endsWith('.html') || u.pathname.endsWith('.js') || u.pathname.endsWith('.css')) {
      const f = path.join(dir, 'pages', path.basename(u.pathname));
      const body = await readFile(f);
      return send(200, u.pathname.endsWith('.js') ? 'text/javascript' : u.pathname.endsWith('.css') ? 'text/css' : 'text/html; charset=utf-8', body);
    }
    // Any other path is an ordinary page of the site, so links lead somewhere.
    return send(200, 'text/html; charset=utf-8', `<!doctype html><meta charset=utf-8><title>${esc(u.pathname)}</title><h1>${esc(u.pathname)}</h1><p>Placeholder page.</p>`);
  } catch (e) {
    return send(404, 'text/plain', 'not found');
  }
  };
}

export function startServer(port = 0) {
  return new Promise((resolve) => {
    const server = http.createServer(handler());
    server.listen(port, '127.0.0.1', () => {
      PORT = server.address().port;
      resolve({ server, port: PORT });
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { port } = await startServer(Number(process.argv[2] ?? 47951));
  console.log(`fc5 fixtures on http://fc5.test:${port}/`);
}
