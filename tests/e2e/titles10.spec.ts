// Round 10: a frame whose longer title merely contains an advert word is not an advert slot
// (a charity's video called "… Christmas TV Ad"), and a map's blank tiles are not adverts.
// Every hide ever applied counts, also one taken back. Pages are our own, with invented names.
import { test, expect, type Worker, type BrowserContext } from '@playwright/test';
import http from 'node:http';
import { configure, launchWithExtension } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
let port = 0;
const text = (n: number) => Array.from({ length: n }, (_, i) => `<p>Paragraph ${i}. The harbour trust trains dogs for people who live alone, and the pups stay with a family for their first year.</p>`).join('');
const fr = (id: string, title: string, path: string, w: number, h: number, attrs = '') => `<iframe id="${id}" title="${title}" src="http://${id}.embedquay.test:${port}/${path}" width="${w}" height="${h}" style="border:0;display:block" ${attrs}></iframe>`;
const PLAYER = 'allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"';
const KEEP = ['video', 'video2', 'video3', 'podcast', 'slides', 'doc', 'ownadvert'];
const SLOTS = ['s1', 's2', 's3', 's4', 's5'];
const pages: Record<string, () => string> = {
  '/works.html': () => `<!doctype html><meta charset="utf-8"><title>Harbour Trust</title><body style="margin:20px;font:16px Georgia"><h1>Sponsor a harbour pup</h1>${text(2)}
${fr('video', 'Believe | Sponsor a Pup | Harbour Trust Christmas TV Ad', 'video', 480, 270, PLAYER)}${text(2)}
${fr('video2', 'Our Christmas advert', 'video', 640, 360, PLAYER)}${text(2)}
${fr('video3', 'Harbour Trust commercial: behind the scenes of our sponsored swim', 'video', 640, 360)}${text(2)}
${fr('podcast', 'The Ad Break, episode 12: who pays for the news', 'podcast', 728, 160)}${text(2)}
${fr('slides', 'Sponsored walks 2026: a slideshow of the best pictures', 'slides', 600, 400)}${text(2)}
${fr('doc', 'Advertising guidelines for volunteers (PDF viewer)', 'doc', 640, 600)}${text(2)}
${fr('ownadvert', 'How we made the advert', 'video', 300, 250)}${text(3)}</body>`,
  '/slots.html': () => `<!doctype html><meta charset="utf-8"><title>Quay Courier</title><body style="margin:20px;font:16px Georgia"><h1>Harbour wall approved</h1>${text(2)}
${fr('s1', 'Advertisement', 'creative', 300, 250)}${text(2)}${fr('s2', '3rd party ad content', 'creative', 728, 90)}${text(2)}${fr('s3', 'Sponsored', 'creative', 300, 250)}${text(2)}
${fr('s4', 'Quayads ad container (4615-722)', 'creative', 300, 600)}${text(2)}${fr('s5', 'Publicité', 'creative', 970, 250)}${text(3)}</body>`,
  // Tiles as map scripts place them: empty boxes at coordinates, the pictures 2.5 s later.
  '/map.html': () => `<!doctype html><meta charset="utf-8"><title>Quay projects</title><body style="margin:20px;font:16px Georgia"><h1>Projects near you</h1>${text(1)}<div id="map" style="position:relative;width:1024px;height:512px;overflow:hidden;background:#e5e3df"><div id="layer" style="position:absolute;left:0;top:0"></div></div>${text(3)}
<script>const L=document.getElementById('layer');const add=(x,y)=>{const t=document.createElement('div');t.className='tile';t.style.cssText='position:absolute;left:'+x*256+'px;top:'+y*256+'px;width:256px;height:256px;transition:opacity 200ms linear';if((x+y)%2)t.innerHTML='<div style="width:256px;height:256px"></div>';L.append(t);setTimeout(()=>{const i=new Image(256,256);i.src='/img';i.style.cssText='position:absolute;left:0;top:0';t.append(i)},2500)};
setTimeout(()=>add(1,0),300);setTimeout(()=>{for(let x=0;x<4;x++)for(let y=0;y<2;y++)if(x!==1||y)add(x,y)},900)</script></body>`,
  '/video': () => `<!doctype html><body style="margin:0;background:#111;color:#fff"><button aria-label="Play" style="position:absolute;left:45%;top:45%">▶</button><div style="position:absolute;bottom:4px;left:4px">0:00 / 1:30</div></body>`,
  '/podcast': () => `<!doctype html><body style="margin:8px"><b>Who pays for the news</b><br><button>Play</button> 0:00 / 42:10</body>`,
  '/slides': () => `<!doctype html><body style="margin:0"><img src="/img" width="600" height="360" alt="Walkers on the quay"><button>Previous</button><button>Next</button> 1 / 14</body>`,
  '/doc': () => `<!doctype html><body style="margin:24px">${text(6)}</body>`,
  '/creative': () => `<!doctype html><body style="margin:0"><a href="http://shop.brandquay.test/landing?click_id=9" target="_blank" style="position:absolute;inset:0;display:block;background:linear-gradient(135deg,#2d5bd7,#111);color:#fff;padding:10px"><b>Winter breaks from £99. Book now</b></a></body>`,
};
const server = http.createServer((req, res) => {
  const p = req.url!.split('?')[0]!;
  if (p === '/img') return void (res.writeHead(200, { 'content-type': 'image/svg+xml' }), res.end('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360"><rect width="100%" height="100%" fill="#9ab"/></svg>'));
  res.writeHead(pages[p] ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
  res.end(pages[p] ? pages[p]!() : 'not found');
});
test.beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true, dist: process.env.WINNOW_DIST, mapAll: true });
  await configure(app.sw, { schema: 2, mode: 'auto', alwaysRun: [], neverRun: [], highlightOnly: false, debug: false, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => {
  await app?.close();
  server.close();
});
async function ever(path: string, ms = 5000): Promise<{ log: string[]; hidden: string[] }> {
  const page = await app.context.newPage();
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const log = ((window as unknown as { ever: string[] }).ever = []) as string[];
    new MutationObserver((ms) => {
      for (const m of ms) {
        const e = m.target as Element;
        if (e.getAttribute('data-winnow')) log.push(`${e.id || e.className || e.tagName}${e.querySelector('iframe')?.id ?? ''}`);
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-winnow'] });
  });
  await page.goto(`http://www.harbour.test:${port}${path}`);
  for (let i = 0; i < 8; i++) {
    await page.mouse.wheel(0, 700);
    await page.waitForTimeout(ms / 16);
  }
  await page.waitForTimeout(ms / 2);
  const r = await page.evaluate(() => ({ log: (window as unknown as { ever: string[] }).ever, hidden: [...document.querySelectorAll('iframe')].filter((f) => f.getBoundingClientRect().height < 2 || getComputedStyle(f).visibility === 'hidden' || f.closest('[data-winnow]')).map((f) => f.id) }));
  await page.close();
  return r;
}

test('a video, podcast, slideshow or document whose longer title contains an advert word is never hidden', async () => {
  const r = await ever('/works.html');
  expect(r.log).toEqual([]);
  expect(r.hidden.filter((id) => KEEP.includes(id))).toEqual([]);
});
test('frames whose title is an advert name still go', async () => {
  expect((await ever('/slots.html')).hidden.sort()).toEqual(SLOTS);
});
test('blank map tiles are never hidden, before or after their pictures arrive', async () => {
  expect((await ever('/map.html', 8000)).log).toEqual([]);
});
