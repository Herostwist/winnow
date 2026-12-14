// Round 10, B4: a hide takes the advert and its own furniture (label, close and "why this ad"
// controls, empty wrappers) and nothing of the site's that happens to share its box. Every hide
// ever applied counts. Pages are our own, with invented names.
import { test, expect, type Worker, type BrowserContext } from '@playwright/test';
import http from 'node:http';
import { configure, launchWithExtension } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
let port = 0;
const text = (n: number) => Array.from({ length: n }, (_, i) => `<p>Paragraph ${i}. The harbour board met on Tuesday to settle the repair of the north wall, and the ferry will run again from the second week of the month.</p>`).join('');
const fr = (id: string, w = 300, h = 250, title = '3rd party ad content') => `<iframe id="${id}" title="${title}" src="http://${id}.slotquay.test:${port}/creative" width="${w}" height="${h}" style="border:0;display:block"></iframe>`;
const wrap = (id: string, w = 300) => `<div class="ad-slot" style="width:${w}px">${fr(id, w)}</div>`;
const icon = '<svg width="20" height="20"><circle cx="10" cy="10" r="8"/></svg>';
const row = 'display:flex;gap:8px;margin-top:10px';
// name → a box holding the advert `name` and something of the site's, marked .keep
const MIXED: Record<string, string> = {
  follow: `<div style="width:340px">${wrap('follow')}<hr><h4 class="keep" style="margin:6px 0">Follow us</h4><div class="keep" style="${row}">${['a', 'b', 'c', 'd'].map((x) => `<a href="http://${x}.social-quay.test/courier" style="width:40px;height:40px;background:#345">${icon}</a>`).join('')}</div></div>`,
  share: `<div style="width:320px">${wrap('share')}<div class="keep" style="${row}">${['a', 'b', 'c'].map((x) => `<a href="http://${x}.social-quay.test/share?u=1" style="width:36px;height:36px;background:#345">${icon}</a>`).join('')}</div></div>`,
  comments: `<div style="width:640px"><div class="keep"><button style="width:200px;height:34px">Start the conversation</button></div><div style="text-align:center"><small>ADVERTISEMENT</small>${wrap('comments')}</div></div>`,
  topics: `<div style="width:575px"><div class="keep"><a href="/topic/harbour">#HARBOUR BOARD</a> <a href="/topic/ferry">#FERRIES</a></div><div style="width:575px">${fr('topics', 575, 390)}</div></div>`,
  weather: `<div class="tile ad-weather" style="width:318px"><div style="background:#eee"><span>Advertisement</span></div>${wrap('weather')}<div class="keep" style="margin-top:8px"><b>WEATHER</b><p style="margin:4px 0">Sat 6 pm: 2°C cloudy with wind</p><a href="/weather">FULL FORECAST</a></div></div>`,
  signup: `<div style="width:320px">${wrap('signup')}<form class="keep" style="margin-top:8px"><input type="email" placeholder="Your email" style="width:180px"><button type="button">Join</button></form></div>`,
  headline: `<div style="width:320px">${wrap('headline')}<a class="keep" href="/news/ferry" style="display:block;margin-top:6px">Ferry back in March</a></div>`,
  note: `<div style="width:320px">${wrap('note')}<p class="keep" style="margin:6px 0">Tide tables, page 12</p></div>`,
  poll: `<div style="width:320px"><div class="keep"><button>Yes</button> <button>No</button></div>${wrap('poll')}</div>`,
  labelled: `<div style="width:330px"><div class="ad-box"><small>Advertisement</small>${fr('labelled')}</div><div class="keep" style="margin-top:8px"><a href="/newsletter">Get the morning email</a></div></div>`,
};
// An advert with nothing but its own furniture: the whole box goes.
const WHOLE: Record<string, string> = {
  w1: `<div class="box" style="width:300px"><small>Advertisement</small>${fr('w1')}</div>`,
  w2: `<div class="box" style="width:300px"><div><span>ADVERTISEMENT</span></div>${wrap('w2')}<small>Article continues below this ad</small></div>`,
  w3: `<div class="box" style="width:300px"><small>Advertisement</small>${fr('w3')}<a href="http://info.slotquay.test/why" style="font-size:11px">Why this ad?</a></div>`,
  w4: `<div class="box" style="width:300px"><button aria-label="Close" style="width:22px;height:22px">×</button><small>Publicité</small>${fr('w4')}</div>`,
  w5: `<div class="box" style="width:300px"><small>Advertisement</small>${fr('w5')}<a href="#" style="display:inline-block;width:14px;height:14px">${icon}</a></div>`,
  w6: `<div class="box" style="width:300px"><div><small>Advertisement</small> <a href="/advertise">Advertise with us</a></div>${fr('w6')}</div>`,
  w7: `<div class="box" style="width:300px">${wrap('w7')}<div></div><div style="height:6px"></div></div>`,
};
// Rows whose title goes only when every item under it went, and nothing else is there.
const ROWS: Record<string, string> = {
  row: `<div class="box"><h3>Picked for you today</h3><div style="display:flex;gap:10px">${[1, 2, 3].map((i) => `<div style="width:300px"><small>Advertisement</small>${fr('row' + i)}</div>`).join('')}</div></div>`,
};
const LATE = `<div style="width:320px"><div id="lateslot" style="min-height:20px;padding:4px"><div class="box" style="width:300px"><small>Advertisement</small>${fr('late')}</div></div></div>`;
const tile = (id: string, host: string, title: string, source: string) => `<div id="${id}" class="dynamic-rec-container" style="width:226px"><a href="http://${host}.slotquay.test/c?x=1" target="_blank" style="display:block;color:#000;text-decoration:none"><img src="/img" width="226" height="150" alt="${title}"><span style="display:block">${title}</span><span class="source" style="color:#888">${source}</span></a></div>`;
const WIDGET = `<div class="rec-widget"><div style="display:flex;gap:12px">${tile('t1', 'a', 'Plumbers hate this one trick for a blocked sink', 'Home Tips Weekly')}${tile('t2', 'b', 'The slippers doctors recommend for tired feet', 'Cosy Step')}${tile('own', 'c', 'Ferry captain thanked for the rescue at the north wall', 'Quay Courier')}${tile('own2', 'd', 'Harbour market to open on Sundays from January', 'Quay Courier')}</div><a href="http://widget.slotquay.test/what" style="font-size:11px">What is Slotquay?</a></div>`;
const page = (title: string, units: Record<string, string>) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta property="og:site_name" content="Quay Courier"><title>${title}</title><body style="margin:20px;font:16px Georgia"><h1>North wall to be repaired</h1>${Object.entries(units).map(([k, v]) => `${text(2)}<section id="u-${k}">${v}</section>`).join('')}${text(3)}</body></html>`;
const pages: Record<string, () => string> = {
  '/mixed.html': () => page('Quay Courier', MIXED),
  '/whole.html': () => page('Quay Courier', WHOLE),
  '/rows.html': () => page('Quay Courier', ROWS),
  '/late.html': () => page('Quay Courier', { late: LATE }).replace('</body>', `<script>setTimeout(()=>document.getElementById('lateslot').insertAdjacentHTML('beforeend','<p class="keep">Ferry times</p>'),6000)</script></body>`),
  // A block first seen with only the site's buttons; its slot fills later.
  '/filled.html': () => page('Quay Courier', { filled: `<div style="width:340px"><div id="slot"><div id="slot2"></div></div><hr><h4 class="keep">Follow us</h4><div class="keep" style="${row}">${['a', 'b', 'c', 'd', 'e'].map((x) => `<a href="http://${x}.social-quay.test/courier" style="width:50px;height:52px;background:#345">${icon}</a>`).join('')}</div></div>` }).replace('</body>', `<script>setTimeout(()=>{document.getElementById('slot2').innerHTML=${JSON.stringify(fr('filled'))};},2500)</script></body>`),
  '/widget.html': () => page('Quay Courier', { widget: WIDGET }),
  '/creative': () => `<!doctype html><body style="margin:0"><a href="http://shop.brandquay.test/landing?click_id=9" target="_blank" style="position:absolute;inset:0;display:block;background:linear-gradient(135deg,#2d5bd7,#111);color:#fff;padding:10px"><b>Winter breaks from £99. Book now</b></a></body>`,
};
const server = http.createServer((req, res) => {
  const p = req.url!.split('?')[0]!;
  if (p === '/img') return void (res.writeHead(200, { 'content-type': 'image/svg+xml' }), res.end('<svg xmlns="http://www.w3.org/2000/svg" width="226" height="150"><rect width="100%" height="100%" fill="#9ab"/></svg>'));
  res.writeHead(pages[p] ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
  res.end(pages[p] ? pages[p]!().replaceAll('.slotquay.test:0/', `.slotquay.test:${port}/`) : 'not found');
});
test.beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true, dist: process.env.WINNOW_DIST, mapAll: true });
  await configure(app.sw, { schema: 2, mode: 'auto', alwaysRun: [], neverRun: [], highlightOnly: false, debug: !!process.env.F10_DUMP, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => {
  await app?.close();
  server.close();
});
async function look(path: string) {
  const p = await app.context.newPage();
  await p.setViewportSize({ width: 1200, height: 900 });
  await p.addInitScript(() => {
    if (window !== window.top) return;
    const took = ((window as unknown as { took: string[] }).took = []) as string[];
    new MutationObserver((ms) => {
      for (const m of ms) {
        const e = m.target as Element;
        if (e.getAttribute('data-winnow') && (e.matches('.keep, .keep *') || e.querySelector('.keep'))) took.push(`${e.closest('section')?.id}: ${e.tagName}.${e.className}`);
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-winnow'] });
  });
  await p.goto(`http://www.harbour.test:${port}${path}`);
  for (let i = 0; i < 14; i++) {
    await p.mouse.wheel(0, 600);
    await p.waitForTimeout(350);
  }
  await p.waitForTimeout(2500);
  const gone = (sel: string) => p.evaluate((s) => Object.fromEntries([...document.querySelectorAll('section[id^=u-]')].map((u) => [u.id.slice(2), [...u.querySelectorAll(s)].map((e) => { const b = e.getBoundingClientRect(); return b.height < 2 || !!e.closest('[data-winnow]') || getComputedStyle(e).visibility === 'hidden'; })])), sel);
  if (process.env.F10_DUMP) console.log(await p.evaluate(() => [...document.querySelectorAll('section')].map((s) => s.outerHTML.replace(/<svg.*?<\/svg>/g, '').slice(0, 420)).join('\n')));
  const tiles = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.dynamic-rec-container')].map((e) => [e.id, e.getBoundingClientRect().height < 2 || !!e.closest('[data-winnow]')])));
  const r = { tiles, took: await p.evaluate(() => (window as unknown as { took: string[] }).took), frames: await gone('iframe'), keep: await gone('.keep'), box: await gone('.box') };
  await p.close();
  return r;
}

test('the advert goes and what the site put beside it stays', async () => {
  const r = await look('/mixed.html');
  expect(r.took).toEqual([]);
  for (const k of Object.keys(MIXED)) expect.soft(r.keep[k], `${k}: site content`).toEqual(r.keep[k]!.map(() => false));
  for (const k of Object.keys(MIXED)) expect.soft(r.frames[k], `${k}: advert`).toEqual([true]);
});
test('an advert with only its label and controls goes whole', async () => {
  const r = await look('/whole.html');
  for (const k of Object.keys(WHOLE)) expect.soft(r.box[k], k).toEqual([true]);
});
test('the title over a row of adverts goes with the row', async () => {
  expect((await look('/rows.html')).box.row).toEqual([true]);
});
test('a line the site adds later to an emptied wrapper is shown', async () => {
  const r = await look('/late.html');
  expect(r.frames.late).toEqual([true]);
  expect(r.keep.late).toEqual([false]);
});
test("the site's own stories in a paid widget stay", async () => {
  const r = await look('/widget.html');
  expect([r.tiles.own, r.tiles.own2]).toEqual([false, false]);
  console.log('paid tiles hidden', r.tiles.t1, r.tiles.t2);
});
test('an advert loaded later into a block of the site\'s goes alone', async () => {
  const r = await look('/filled.html');
  expect(r.took).toEqual([]);
  expect(r.keep.filled).toEqual([false, false]);
  expect(r.frames.filled).toEqual([true]);
});
