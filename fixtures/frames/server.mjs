// Round 7: pages whose frames describe themselves (content/frameSelf.ts).
//   node fixtures/frames/server.mjs [port]     page at http://news.test:<port>/article.html
// Every host resolves to 127.0.0.1 in the test browser (launchWithExtension mapAll). The ad
// frames copy the structure real ad servers use: an unnamed slot frame from an ad host, a
// second frame inside it from the creative's host, a link through a click redirect wrapping
// the picture, and a small "why this ad" icon in a corner. The widgets are the frames a page
// embeds that are not ads: a map, a video player, a chart, a payment form, a social post, a
// code sandbox and a comment box. Ground truth: data-truth="ad" / "keep" on each frame's box.
import http from 'node:http';
import { fileURLToPath } from 'node:url';

let PORT = 0;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const H = (host, path) => `http://${host}:${PORT}${path}`;

function svg(w, h, label, hue = 200) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="hsl(${hue} 40% 60%)"/><circle cx="${w * 0.75}" cy="${h * 0.35}" r="${Math.min(w, h) * 0.2}" fill="hsl(${(hue + 50) % 360} 50% 50%)"/><text x="50%" y="60%" font-family="sans-serif" font-size="${Math.max(10, Math.min(w, h) / 9)}" text-anchor="middle">${esc(label)}</text></svg>`;
}
const tile = (x, y) => `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="hsl(${(x * 37 + y * 11) % 360} 20% 85%)"/><path d="M0 ${y * 20 % 256} L256 ${(y * 40 + 90) % 256}" stroke="#999" stroke-width="6"/></svg>`;

const docs = {
  // An ad server's slot frame: nothing but the creative's frame inside it.
  slot: (q) => `<!doctype html><meta charset=utf-8><style>html,body{margin:0;overflow:hidden}</style><iframe src="${H('cdn.creatives.test', `/creative?${q.toString()}`)}" width="${q.get('w')}" height="${q.get('h')}" frameborder=0 scrolling=no></iframe>`,
  // The creative: one click-through over the picture, through a redirect carrying the brand's
  // address, a call to action, and the small info icon in the top-right corner.
  creative: (q) => {
    const w = Number(q.get('w')), h = Number(q.get('h'));
    const dest = encodeURIComponent(`https://www.${q.get('brand') || 'brand'}.test/offer?utm_source=display`);
    return `<!doctype html><meta charset=utf-8><style>html,body{margin:0;overflow:hidden;font-family:Arial}a.c{position:absolute;inset:0;display:block}.cta{position:absolute;left:12px;bottom:12px;background:#fff;color:#000;padding:4px 10px;border-radius:3px;font-size:12px}.i{position:absolute;right:0;top:0;width:15px;height:15px}</style>
<a class=c href="${H('click.adnet.test', `/aclk?sa=L&ai=CkqQ7hYdFZm9xKLe8ag3Hx9VbcPqm1N2f3wE4kBHq0sSNlQoQASDdjZ0hYMme8oKQpPw&adurl=${dest}`)}" target=_blank><img src="${H('cdn.creatives.test', `/img?w=${w}&h=${h}&t=${encodeURIComponent(q.get('text') || 'Winter sale')}`)}" width=${w} height=${h}><span class=cta>${esc(q.get('cta') || 'Shop now')}</span></a>
<a class=i href="${H('adinfo.adnet.test', '/why')}" target=_blank><img src="${H('cdn.creatives.test', '/img?w=15&h=15&t=i')}" width=15 height=15 alt=""></a>`;
  },
  // A slot whose creative arrives late (?after= ms): the page has already found and sent the
  // slot's region to the model when the creative's report comes in.
  lateSlot: (q) => `<!doctype html><meta charset=utf-8><style>html,body{margin:0;overflow:hidden}</style><script>setTimeout(()=>{const f=document.createElement('iframe');f.src=${JSON.stringify(H('cdn.creatives.test', `/creative?${q.toString()}`))};f.width=${Number(q.get('w'))};f.height=${Number(q.get('h'))};f.frameBorder='0';f.scrolling='no';document.body.append(f)},${Number(q.get('after') || 1200)})</script>`,
  // A creative written by script into an about:blank frame (no address at all).
  blankHost: (q) => `<!doctype html><meta charset=utf-8><style>html,body{margin:0}</style><iframe id=f width=${q.get('w')} height=${q.get('h')} frameborder=0></iframe><script>
const d=document.getElementById('f').contentDocument;d.open();d.write(${JSON.stringify(`<style>body{margin:0}a{display:block}</style><a href="${H('click.adnet.test', '/pagead/clk?id=Q2tqUTdoWWRGWm05eEtMZThhZzNIeDlWYmNQcW0xTjJmM3dFNGtCSHEwc1NObFFvUUFTRGRqWjA&adurl=https%3A%2F%2Fshop.example-brand.test%2F')}" target=_blank><img src="${H('cdn.creatives.test', '/img?w=728&h=90&t=Spring%20offers')}" width=728 height=90></a><a href="${H('adinfo.adnet.test', '/why')}" style="position:absolute;right:0;top:0"><img src="${H('cdn.creatives.test', '/img?w=15&h=15&t=i')}" width=15 height=15></a>`)});d.close();</script>`,
  // An unfilled slot: the frame exists, nothing renders.
  empty: () => `<!doctype html><meta charset=utf-8><style>html,body{margin:0}</style>`,
  map: () => `<!doctype html><meta charset=utf-8><style>html,body{margin:0;overflow:hidden}.t{position:absolute}.z{position:absolute;right:8px;top:8px;display:flex;flex-direction:column}</style>${[0, 1].flatMap((x) => [0, 1, 2].map((y) => `<img class=t style="left:${x * 256}px;top:${y * 256 - 100}px" src="${H('tiles.maps.test', `/tile?x=${x}&y=${y}`)}" width=256 height=256>`)).join('')}<img class=t style="left:512px;top:0" src="${H('tiles.maps.test', '/tile?x=2&y=0')}" width=256 height=256><div class=z><button aria-label="Zoom in">+</button><button aria-label="Zoom out">−</button></div><a href="${H('maps.test', '/place?id=1')}" style="position:absolute;left:4px;bottom:4px;font-size:11px">View larger map</a>`,
  player: () => `<!doctype html><meta charset=utf-8><style>html,body{margin:0;background:#000}video{width:100%;height:100%}</style><video controls src="${H('video.test', '/clip.mp4')}" poster="${H('video.test', '/img?w=640&h=360&t=Interview')}"></video>`,
  chart: () => `<!doctype html><meta charset=utf-8><style>body{margin:0;font:12px sans-serif}</style><h3 style="margin:6px">Unemployment rate, %</h3><svg width=300 height=200>${[0, 2, 4, 6, 8, 10].map((v, i) => `<text x=4 y=${190 - i * 30}>${v}</text>`).join('')}${[2019, 2020, 2021, 2022, 2023].map((y, i) => `<text x=${40 + i * 50} y=198>${y}</text>`).join('')}<polyline fill=none stroke=#06c stroke-width=2 points="40,150 90,60 140,100 190,130 240,140"/></svg>`,
  payment: () => `<!doctype html><meta charset=utf-8><style>body{font:14px sans-serif;margin:8px}input{display:block;margin:4px 0;width:90%}</style><label>Card number<input inputmode=numeric autocomplete=cc-number></label><label>Expiry<input autocomplete=cc-exp></label><label>CVC<input autocomplete=cc-csc></label><button>Pay £12.00</button>`,
  login: () => `<!doctype html><meta charset=utf-8><style>body{font:14px sans-serif;margin:8px}</style><h2>Sign in to comment</h2><input type=email placeholder=Email><input type=password placeholder=Password><button>Sign in</button>`,
  social: () => `<!doctype html><meta charset=utf-8><style>body{font:14px sans-serif;margin:10px;border:1px solid #ddd;border-radius:10px;padding:10px}</style><a href="${H('social.test', '/@cityhall')}"><b>City Hall</b> @cityhall</a><p>The new bridge opens to cyclists on Monday. Here is the route map and the opening times for the first week.</p><img src="${H('social.test', '/img?w=260&h=140&t=Bridge')}" width=260 height=140><div><a href="${H('social.test', '/cityhall/status/1')}">10:24 AM · Mar 3</a> · <a href="${H('social.test', '/intent/like?id=1')}">♥ 1,204</a> · <a href="${H('social.test', '/intent/reply?id=1')}">Reply</a></div>`,
  sandbox: () => `<!doctype html><meta charset=utf-8><style>body{margin:0;font:13px monospace;display:flex}pre{flex:1;margin:0;padding:8px;background:#272822;color:#f8f8f2;height:240px;overflow:auto}</style><pre>${esc(Array.from({ length: 60 }, (_, i) => `function step${i}(state) {\n  return { ...state, count: state.count + ${i} };\n}`).join('\n'))}</pre><button>Run</button>`,
  comments: () => `<!doctype html><meta charset=utf-8><style>body{font:14px sans-serif;margin:8px}</style><h3>42 comments</h3><textarea placeholder="Join the discussion"></textarea>${Array.from({ length: 6 }, (_, i) => `<div><b>reader${i}</b><p>I think the council should have published the costs earlier. ${'More detail here. '.repeat(3)}</p><a href="#">Reply</a></div>`).join('')}<nav><a href="?p=1">1</a> <a href="?p=2">2</a> <a href="?p=3">3</a></nav>`,
};

const P = (t) => `<p>${t} ${'The council met on Tuesday to discuss the new transport plan, which would add bus lanes and cycle routes across the city centre over the next three years. '.repeat(2)}</p>`;
function article() {
  const box = (truth, w, h, src, extra = '') => `<div class=slot data-truth="${truth}" style="width:${w}px;margin:18px auto">${extra}<iframe src="${src}" width=${w} height=${h} frameborder=0 scrolling=no></iframe></div>`;
  const q = (o) => new URLSearchParams(o).toString();
  return `<!doctype html><html lang=en><meta charset=utf-8><title>Transport plan approved - City News</title><style>body{font:16px Georgia,serif;max-width:980px;margin:0 auto}header,footer{padding:10px;background:#eee}main{display:flex;gap:20px}article{flex:1}aside{width:300px}</style>
<header><a href="/">City News</a> · <a href="/politics">Politics</a> · <a href="/sport">Sport</a></header>
<div id=top data-truth=ad style="width:728px;margin:10px auto"><iframe src="${H('ads.adnet.test', `/slot?${q({ w: 728, h: 90, brand: 'tyres', text: 'Winter tyres -20%', cta: 'Shop now' })}`)}" width=728 height=90 frameborder=0 scrolling=no></iframe></div>
<main><article><h1>Transport plan approved after long debate</h1>${P('City officials approved the plan.')}
${box('ad', 300, 250, H('ads.adnet.test', `/slot?${q({ w: 300, h: 250, brand: 'bank', text: 'Fixed rate 4.1%', cta: 'Learn more' })}`))}
${P('Opponents said the plan was rushed.')}
${box('keep', 600, 350, H('www.maps.test', '/map'))}
${P('The route runs along the river.')}
${box('keep', 640, 360, H('player.video.test', '/player'))}
${P('Figures from the statistics office show a steady fall.')}
${box('keep', 300, 220, H('charts.stats.test', '/chart'))}
${box('ad', 728, 90, H('news.test', '/blankHost?w=728&h=90'))}
${P('Readers can support local reporting.')}
${box('keep', 360, 220, H('pay.checkout.test', '/payment'))}
${box('keep', 360, 200, H('accounts.comments.test', '/login'))}
${box('keep', 300, 360, H('embed.social.test', '/social'))}
${box('keep', 640, 260, H('sandbox.code.test', '/sandbox'))}
${box('keep', 600, 400, H('widget.comments.test', '/comments'))}
${P('The plan will be reviewed next year.')}</article>
<aside>${box('ad', 300, 600, H('ads.adnet.test', `/slot?${q({ w: 300, h: 600, brand: 'travel', text: 'City breaks from £99', cta: 'Book now' })}`))}
${box('empty', 300, 250, H('ads.adnet.test', '/empty'))}</aside></main>
<footer>© City News</footer></html>`;
}

export function startServer(port = 0) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, `http://${req.headers.host}`);
    const send = (type, body) => {
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
      res.end(body);
    };
    const name = u.pathname.slice(1);
    if (u.pathname === '/article.html') return send('text/html; charset=utf-8', article());
    if (u.pathname === '/late.html') {
      const q = new URLSearchParams({ w: '300', h: '250', brand: 'bank', text: 'Fixed rate 4.1%', cta: 'Learn more', after: u.searchParams.get('after') || '1200' });
      return send('text/html; charset=utf-8', `<!doctype html><html lang=en><meta charset=utf-8><title>Late slot - City News</title><body style="font:16px Georgia,serif;max-width:900px;margin:0 auto"><h1>Budget vote delayed</h1>${P('The vote moves to next week.')}<div id=late data-truth=ad style="width:300px;margin:18px auto"><iframe src="${H('ads.adnet.test', `/lateSlot?${q.toString()}`)}" width=300 height=250 frameborder=0 scrolling=no></iframe></div>${P('Councillors asked for more time.')}</body></html>`);
    }
    if (u.pathname === '/img') return send('image/svg+xml', svg(Number(u.searchParams.get('w') || 300), Number(u.searchParams.get('h') || 200), u.searchParams.get('t') || ''));
    if (u.pathname === '/tile') return send('image/svg+xml', tile(Number(u.searchParams.get('x')), Number(u.searchParams.get('y'))));
    if (docs[name]) return send('text/html; charset=utf-8', docs[name](u.searchParams));
    res.writeHead(404).end();
  });
  return new Promise((resolve) =>
    server.listen(port, () => {
      PORT = server.address().port;
      resolve({ server, port: PORT });
    }),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { port } = await startServer(Number(process.argv[2] || 8095));
  console.log(`http://news.test:${port}/article.html`);
}
