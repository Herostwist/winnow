// Automatic hides must spare the site's neighbours even for the first paint.
// These local pages deliberately use ordinary names for the units under test.
import { test, expect, type BrowserContext, type Worker } from '@playwright/test';
import http from 'node:http';
import { configure, launchWithExtension } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
let port: number;
const story = '<p>The bridge will open in time for the spring market. The council has also agreed to extend the cycle path beyond the river to the station.</p>';
const image = '<img width="600" height="200" src="/pic" alt="">';
const picture = (word: string) => `<div class="paid"><small>${word}</small><a href="https://wintershop.test/sale">${image}${word === 'Sponsored' ? '<b>Save 25% on winter boots</b>' : ''}</a></div>`;
const frame = () => `<iframe width="600" height="200" title="Advertisement" src="http://vendor.test:${port}/frame"></iframe>`;
const row = (body: string) => `<div class="row">${body}</div>${story}`;
const tile = (i: number, paid: boolean) => {
  const href = `https://recommender.test/c?item=${i}`;
  const byline = paid ? 'Heron Travel <span>|</span> <span>Sponsored</span>' : 'Marsh Journal';
  return `<div class="tile ${paid ? 'paid' : 'keep'}"><a href="${href}"><img src="/pic" width="170" height="110" alt=""></a>
    <a href="${href}"><span>Where to spend the first week of summer</span><small>${byline}</small></a></div>`;
};
const banner = '<small class="paid">Advertisement</small><a class="paid" href="https://camping.test/sale"><img width="600" height="140" style="display:block" alt="Tents 25% off" src="/pic"></a>';
const weather = '<weather-station class="keep" style="display:block"></weather-station>';
const sound = '<div class="keep" role="switch" aria-label="Listen" aria-checked="false" tabindex="0">♪</div>';
const rates = '<a class="keep" href="/rates">Advertise with us</a>';
const subscription = '<a class="keep" href="/join">Subscribe for ad-free reading</a>';
const mixed = (side: string, nested = false) =>
  row(`<section style="width:620px">${nested ? '<div>' + banner + '</div>' : banner}${side}</section>`);
const headline = (query: string, text: string, paid: boolean, attrs = '') => row(
  '<section style="width:620px"><small class="paid">Paid content</small>' +
  '<a class="paid" href="https://wintershop.test/offers?item=32&amp;utm_content=picture">' + image + '</a>' +
  `<h3 class="${paid ? 'paid' : 'keep'}"><a ${attrs} href="https://wintershop.test/offers?${query}">${text}</a></h3></section>`);

const pages: Record<string, () => string> = {
  '/square': () => ['direct', 'wrapper', 'gap', 'byline', 'nested'].map(mode => {
    const link = '<a class="paid" href="https://merchant.test/boots"><img width="300" height="250" src="/pic"></a>';
    const item = mode === 'direct' ? link : mode === 'gap' ? '<span style="display:block;height:2px"></span>' + link :
      mode === 'nested' ? '<div><div>' + link + '</div></div>' : '<div>' + link + '</div>';
    const notice = mode === 'byline' ? 'By Ann Jones, transport correspondent' :
      'Southern services leave from platform six. The lift is out of service.';
    return row('<section style="width:420px"><small class="paid">Advertisement</small>' + item +
      '<p class="keep">' + notice + '</p></section>');
  }).join(''),
  '/linked-captions': () =>
    headline('item=32&amp;utm_content=title', 'Save 25% on winter boots', true) +
    headline('item=33&amp;utm_content=title', 'Local guide to winter trails', false) +
    headline('item=32&amp;utm_content=title', 'Open reading options', false, 'aria-haspopup="menu"') +
    headline('item=32&amp;utm_content=https%3A%2F%2Fmarshjournal.test%2Fnews', 'Return to today’s news', false),
  '/caption-variants': () => [
    '<small class="paid"><span>Advertisement</span></small>',
    '<small class="paid"><b>Advertisement</b></small>',
    '<strong style="display:block;font-size:12px" class="paid">Advertisement</strong>',
    '<small class="paid">Advertisement</small><br>',
    '<div class="paid"><em><span>Advertisement</span></em></div>',
  ].map(caption => row('<section style="width:620px">' + caption + banner.slice(banner.indexOf('<a ')) +
    '<button class="keep" aria-label="Play this article">♫</button></section>')).join(''),
  '/banner-extras': () => mixed('<button class="keep" aria-label="Report">Report</button>') +
    mixed('<button class="keep">…</button>') +
    mixed('<a class="keep" href="#">…</a>') +
    mixed('<p class="keep">Follow the weekly newspaper on your favourite podcast app.</p>') +
    mixed('<div class="keep shadow"> </div>') +
    row('<section><article class="shadow">' + banner + '</article></section>') +
    row('<section style="width:620px"><div class="keep shadow"></div>' + banner + '</section>'),
  '/service-notices': () =>
    mixed('<p class="keep">Last train departs from platform four. Step-free access from the west.</p>') +
    mixed('<p role="status" class="keep">The lifts on platform two are unavailable this weekend.</p>') +
    mixed('<p class="keep" aria-live="polite">Service status</p>').replace('Advertisement', '<span>Advertisement</span>'),
  '/repurposed': () => mixed('<button id="reuse" aria-label="Why this ad?">ⓘ</button>') + story.repeat(8),
  '/hidden-actions': () => '<span hidden id="actions">More story actions</span><style>body:not(.awake) .waiting{display:none}</style>' +
    mixed('<button class="keep" aria-labelledby="actions" aria-haspopup="menu">…</button>') +
    mixed('<div class="keep shadow"></div>') +
    mixed('<button hidden class="keep" aria-label="Listen to this report">♫</button>') +
    mixed('<a class="keep waiting" href="/member">Subscribe for ad-free reading</a>') +
    mixed('<details class="keep" hidden><summary>More routes</summary>Bus times</details>') +
    mixed('<button class="keep" aria-label="Find an accessible route">♿</button>').replace('Advertisement','AD') +
    mixed('<button class="keep" aria-label="Find an accessible route">♿</button>').replace('Advertisement','Paid Post') +
    mixed('<button class="keep" aria-labelledby="actions" aria-haspopup="menu">…</button>').replace('Advertisement','Sponsored'),
  '/neighbours': () => [
    row(picture('Advertisement') + '<button class="keep" aria-label="Bookmark"><svg width="20" height="20"></svg></button>'),
    row('<h2 class="keep">Reader comments</h2>' + picture('Sponsored')),
    row(picture('Advertisement') + '<div class="keep">London 12°C</div>'),
    row(`<div class="paid ad-slot">${frame()}</div><a class="keep" href="/pub">Pub of the year</a>`),
    row(`<div class="paid ad-slot">${frame()}</div><button class="keep" aria-label="Like">♡</button>`),
    row(`<div class="paid ad-slot"><small>Advertisement</small>${frame()}<div>Skip in 10</div></div>`),
    row(`<div class="ad-slot"><small class="paid">Advertisement</small><div class="paid">${frame()}</div><a href="/offers" class="keep">Subscribe</a></div>`),
  ].join(''),
  '/widgets': () => mixed(weather) + mixed(sound) + mixed(rates) + mixed(subscription) + mixed(weather, true) + mixed(sound, true) +
    `<script>
      for (const el of document.querySelectorAll('weather-station')) {
        const root = el.attachShadow({mode:'open'});
        root.innerHTML = '<button>Weather</button>';
        root.querySelector('button').onclick = () => el.dataset.used='yes';
      }
      for (const sw of document.querySelectorAll('[role=switch]')) sw.onclick = () => sw.setAttribute('aria-checked', 'true');
    </script>`,
  '/widget-rows': () => [sound, '<h3>More from this issue</h3>' + weather].map(head =>
    `<section>${head}<div><div>${banner}</div><div>${banner}</div></div></section>${story}`,
  ).join('') + `<script>document.querySelector('weather-station').attachShadow({mode:'open'}).innerHTML='<button>Weather</button>'</script>`,
  '/new-controls': () => mixed('') + mixed('') + mixed('') + mixed(''),
  '/later': () => row(picture('Sponsored') + '<local-feed class="keep"></local-feed>') + row(picture('Advertisement')) + row(picture('Sponsored')),
  '/recommendations': () => `<h2>More to read</h2><div class="tiles">${Array.from({ length: 8 }, (_, i) => tile(i, i % 3 !== 0)).join('')}</div>
    ${story}<div class="keep"><a href="https://library.test/glossary"><img width="300" height="130" src="/pic"><span>A history of online <em>advertising</em></span></a></div>`,
  '/products': () => `<h2>Summer shoes</h2><div class="tiles">${Array.from({ length: 8 }, (_, i) => {
    const paid = [1, 4].includes(i);
    const href = paid ? 'https://summershoes.test/buy/' + i : '/products/' + i;
    return `<div class="tile ${paid ? 'paid' : 'keep'}"><small>${paid ? 'Sponsored' : 'In stock'}</small>
      <a href="${href}"><img src="/pic" width="170" height="170" alt=""><h3>Hiking shoe ${i}</h3></a><p>£${30 + i}.99</p><button>Add to basket</button></div>`;
  }).join('')}</div>`,
  '/heading': () => `<div id="group"><section><h3 id="heading">Around the web</h3>
    <div style="display:flex;gap:10px">${['wintershop','springstore'].map(host => `<div class="paid" style="width:300px"><small>Sponsored</small><a href="https://${host}.test/sale"><img src="/pic" width="300" height="200" alt=""></a><a href="https://${host}.test/sale">Holiday bargains this summer</a></div>`).join('')}</div></section></div>
    <div class="keep"><a href="/about">About the Journal</a></div>${story.repeat(18)}`,
  '/appeals': () => `<h2>Sponsor a tree</h2><div class="tiles">${['Oak', 'Alder', 'Elm', 'Beech', 'Hazel'].map((name, i) =>
    `<div class="keep tile">${i % 2 ? '<small>Sponsored</small>' : ''}<a href="/tree/${i}"><img src="/pic" width="170" height="110"><b>${name}</b></a><p>£${4 + i} per month</p><a href="/tree/${i}#more">Sponsor ${name}</a></div>`).join('')}</div>
    ${story}<div class="keep"><p>Lead sponsor of the festival</p><a href="https://brand.test/"><img width="300" height="120" src="/pic" alt="Oak Bank"></a></div>
    ${story}<div class="keep"><iframe title="Advertising explained – podcast player" src="http://audio.test:${port}/frame" width="600" height="200"></iframe></div>`,
};
const server = http.createServer((req, res) => {
  const url = req.url!;
  if (url === '/pic') {
    res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect width="600" height="200" fill="#38a"/></svg>');
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  if (url === '/arrivals' || url === '/arrivals-offscreen') {
    const framed = `<div class="ad-slot"><iframe width="300" height="250" style="border:none" title="Advertisement" src="http://vendor.test:${port}/offer"></iframe></div>`;
    const offers = [picture('Advertisement'), framed, picture('Advertisement'), framed];
    const rows = offers.map((offer,i) => row(`<div class="wrap"><div class="slot">${offer}</div>${i === 2 ? '<p class="empty"></p>' : ''}</div>`));
    return void res.end(`<!doctype html><html lang="en"><style>
      main{width:750px;padding-top:${url === '/arrivals-offscreen' ? '110vh' : '0'}}small{display:block}.row{padding:5px}.wrap:has(iframe){width:300px}</style>
      <main><h1>News</h1>${story}${rows.join('')}</main>`);
  }
  if (url === '/offer') return void res.end('<body style="margin:0"><a href="http://merchant.test/order"><img width="300" height="250" src="/pic" alt="Shop winter boots"></a></body>');
  if (url === '/frame') return void res.end('<a href="https://boots.test/order">Shop the winter sale</a>');
  res.end(`<!doctype html><html lang="en"><meta property="og:site_name" content="Marsh Journal">
    <style>main{width:760px;margin:auto}p{padding:14px}small{font:11px Arial;display:block}iframe{border:0}.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.tile{width:174px}</style>
    <main><h1>Plans for a new bridge</h1>${story}${pages[url]?.() ?? ''}${story.repeat(5)}</main></html>`);
});

test.beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  port = (server.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { debug: !!process.env.BOUNDARIES_DEBUG });
});
test.afterAll(async () => {
  await app?.close();
  server.close();
});

for (const path of Object.keys(pages)) test(`automatic boundaries ${path}`, async () => {
  const page = await app.context.newPage();
  try {
    await page.addInitScript(() => {
      const taken = ((window as any).taken = []) as string[];
      new MutationObserver((records) => {
        for (const record of records) {
          const el = record.target as Element;
          // Rechecking a changed wrapper can lift and restore its mark
          // synchronously. A removal of an earlier hide isn't a new hide.
          const current = el.getAttribute(record.attributeName!);
          if (current !== 'hold' && current !== 'hide') continue;
          if (el.closest('.keep') || el.querySelector('.keep')) taken.push(el.outerHTML.slice(0, 180));
        }
      }).observe(document, { subtree: true, attributeFilter: ['data-winnow', 'data-winnow-group'] });
    });
    await page.goto(`http://marshjournal.test:${port}${path}`);
    await page.waitForTimeout(1200);
    if (path === '/service-notices') {
      const status = page.locator('[aria-live=polite].keep');
      await expect(status).toBeVisible();
      await status.evaluate(e => { e.textContent = 'Last train delayed by fifteen minutes.'; });
    }
    if (path === '/banner-extras') {
      await page.evaluate(()=>document.querySelectorAll('.shadow').forEach(el => {
        el.attachShadow({mode:'open'}).innerHTML = '<slot></slot><button>Local weather</button>';
      }));
      if (process.env.BOUNDARIES_DEBUG) console.log(await page.locator('.row').evaluateAll(rows => rows.map(e=>e.outerHTML)));
      for (const b of await page.getByText('Local weather').all()) await b.click({timeout: 1800});
    }
    if (path === '/repurposed') {
      const button = page.locator('#reuse');
      await expect(button).toBeHidden({ timeout: 4000 });
      await button.evaluate(el => {
        el.setAttribute('aria-label', 'More story actions');
        el.setAttribute('aria-haspopup', 'menu');
      });
      await expect(button).toBeVisible({ timeout: 1500 });
      await button.click();
    }
    if (path === '/hidden-actions') {
      await page.evaluate(() => {
        document.querySelectorAll('.keep').forEach(x => x.removeAttribute('hidden'));
        document.body.classList.add('awake');
        document.querySelector('.shadow')!.attachShadow({mode:'open'}).innerHTML='<button>Travel forecast</button>';
      });
    }
    if (path === '/heading') {
      if (process.env.BOUNDARIES_DEBUG) console.log(await page.locator('#group').evaluate(e => e.outerHTML));
      await expect(page.locator('#heading')).toBeHidden({ timeout: 4000 });
      await page.evaluate(() => {
        const title = document.querySelector('#heading')!;
        const watch = () => {
          if (title.getClientRects().length) (window as any).taken.push('heading visible during scroll');
          requestAnimationFrame(watch);
        };
        requestAnimationFrame(watch);
      });
    }
    if (path === '/widgets') {
      for (const button of await page.getByRole('button', { name: 'Weather' }).all()) await button.click();
      await expect(page.locator('weather-station[data-used=yes]')).toHaveCount(2);
      for (const toggle of await page.getByRole('switch').all()) await toggle.click();
      await expect(page.locator('[role=switch][aria-checked=true]')).toHaveCount(2);
    }
    if (path === '/new-controls') {
      await expect(page.locator('section').first()).toBeHidden();
      const appeared = await page.evaluate(async sides => {
        document.querySelectorAll('section').forEach((section, i) => section.insertAdjacentHTML('beforeend', sides[i]!));
        document.querySelector('weather-station')!.attachShadow({ mode: 'open' }).innerHTML = '<button>Weather</button>';
        await new Promise(requestAnimationFrame);
        return [...document.querySelectorAll('.keep')].every(el => el.checkVisibility({ visibilityProperty: true }));
      }, [rates, subscription, weather, sound]);
      expect(appeared).toBe(true);
    }
    if (path === '/later') {
      await page.evaluate(() => {
        document.querySelector('local-feed')!.attachShadow({ mode: 'open' }).innerHTML = '<a href="/weather">Local weather</a>';
        document.querySelectorAll('.row')[2]!.insertAdjacentHTML('beforeend', '<button class="keep" aria-label="Bookmark"><svg width="22" height="22"></svg></button>');
        document.querySelectorAll('.row')[1]!.insertAdjacentHTML('beforeend', '<a class="keep" href="/news">Local news</a>');
      });
      await page.waitForTimeout(1300);
    }
    for (let step = 0; step < 6; step++) {
      await page.mouse.wheel(0, 650);
      await page.waitForTimeout(220);
    }
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => (window as any).taken)).toEqual([]);
    if (path === '/heading') {
      // A responsive widget repeatedly shortens descriptions to fit the layout.
      // Count actual visible frames, including between scans.
      const frames = await page.locator('#group').evaluate(async el => {
        const a = el.querySelectorAll('.paid a:last-child');
        let visible = 0;
        const stop = performance.now()+2800;
        const watch = () => {
          if (Array.from(a).some(x=>x.checkVisibility({visibilityProperty:true}))) visible++;
          if (performance.now()<stop) requestAnimationFrame(watch);
        };
        watch();
        for (const ending of ['...', ' with fantastic discounts', '…', ' with fantastic discounts']) {
          for (const x of a) x.textContent = 'Holiday bargains this summer' + ending;
          await new Promise(resolve=>setTimeout(resolve,680));
        }
        return visible;
      });
      expect(frames,'paid copy painted while being truncated').toBe(0);
      // The heading can return when this stops being an all-paid widget.
      await page.locator('#group').evaluate((el) => el.insertAdjacentHTML('beforeend', '<a href="/local" class="keep">Local stories</a>'));
      await expect(page.getByText('Local stories')).toBeVisible();
    }
    if (process.env.BOUNDARIES_DEBUG && path === '/neighbours') console.log(await page.locator('.row').last().evaluate(e => e.outerHTML));
    for (const item of await page.locator('.keep').all()) await expect(item).toBeVisible();
    for (const item of await page.locator('.paid').all()) await expect(item).toBeHidden();
  } finally {
    await page.close();
  }
});

for (const position of ['offscreen','reading'] as const) test('late stories, corrections and controls are usable on the first frame, with no returning banner — ' + position, async () => {
  const page = await app.context.newPage();
  try {
    const url = 'http://journal.test:' + port + (position === 'offscreen' ? '/arrivals-offscreen' : '/arrivals');
    // Exercise both the fully collapsed path and retained space on a painted page.
    await page.goto(url);
    const slots = page.locator('.slot img,.slot iframe');
    await expect(slots).toHaveCount(4);
    for (const f of page.frames().slice(1)) await expect(f.locator('a[href]')).toHaveCount(1);
    await expect.poll(() => slots.evaluateAll((nodes, away) => nodes.map(el => {
      const marker = el.closest('[data-winnow]')?.getAttribute('data-winnow');
      return (marker === 'hide' || (!away && marker === 'hold')) &&
        !el.checkVisibility({visibilityProperty:true}) ? 'hidden' : el.tagName;
    }), position === 'offscreen')).toEqual(Array(4).fill('hidden'));
    await page.waitForTimeout(700);
    const frames = await page.evaluate(async () => {
      const failures = new Set<string>();
      const wrappers = Array.from(document.querySelectorAll('.wrap'));
      const slot = (i: number) => wrappers[i]!.querySelector('.slot')!;
      wrappers[0]!.insertAdjacentHTML('beforeend','<a class="site" href="/read">Bridge closed for repairs</a>');
      wrappers[1]!.insertAdjacentHTML('beforeend','<form class="site"><input><button>Save</button></form>');
      const note = wrappers[2]!.querySelector('p')!;
      note.className = 'site';
      note.textContent = 'Correction to the article, the date has changed.';
      wrappers[3]!.insertAdjacentHTML('afterbegin','<p class="site">Tide times have changed.</p>');
      for (let step = 0; step < 15; step++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        wrappers.forEach((w,i) => {
          if (!w.querySelector('.site')!.checkVisibility({ visibilityProperty: true })) failures.add('site ' + i);
          if (slot(i).querySelector('img,iframe')!.checkVisibility({ visibilityProperty: true })) failures.add('banner ' + i);
        });
      }
      return [...failures];
    });
    expect(frames).toEqual([]);
  } finally { await page.close(); }
});

test('a control revealed only through page CSS stays reachable beside a paid row', async () => {
  const page = await app.context.newPage();
  try {
    const html = pages['/heading']!().replace('<div style="display:flex;gap:10px">',
      '<div style="display:flex;gap:10px"><button onclick="this.textContent=\'Forecast\'" id="weather">Weather</button>');
    const url = 'http://marshjournal.test:' + port + '/weather';
    await page.route(url, route => route.fulfill({ contentType: 'text/html',
      body: `<!doctype html><html lang="en"><style>main{width:760px}small{font:11px Arial;display:block}
        body:not(.ready) #weather{display:none}</style><main><h1>Plans for a bridge</h1>${story}${html}</main>` }));
    await page.goto(url);
    await expect(page.locator('.paid')).toHaveCount(2);
    for (const card of await page.locator('.paid').all()) await expect(card).toBeHidden();
    await page.waitForTimeout(700);
    const weather = page.locator('#weather');
    expect(await weather.evaluate(el => el.closest('[data-winnow="hide"],[data-winnow-group="hide"]')?.tagName)).toBeUndefined();
    await page.evaluate(() => document.body.classList.add('ready'));
    await weather.click({ timeout: 2000 });
    await expect(weather).toHaveText('Forecast');
    for (const card of await page.locator('.paid').all()) await expect(card).toBeHidden();
  } finally { await page.close(); }
});

for (const variant of ['weather', 'subscription', 'status', 'later', 'later-icon', 'later-switch', 'later-replace', 'ordinary-slide', 'slide-alert', 'slide-text', 'slide-menu', 'slide-details', 'slide-no-link', 'plain'] as const) {
  test('a single exposed sponsored slide cannot own adjacent site content — ' + variant, async () => {
    const page = await app.context.newPage();
    const url = 'http://marshjournal.test:' + port + '/slides-' + variant;
    const child = variant === 'subscription' ? '<a href="/offers" id="extra">Subscribe for local offers</a>' :
      variant === 'weather' ? '<button id="extra" aria-label="Local forecast">☀</button>' :
      variant === 'status' ? '<p role="status" id="extra">The causeway is closed until midday.</p>' : '';
    const slide = (i: number) => `<div class="slide" ${i ? 'hidden' : ''}><small>Sponsored</small>
      <a href="https://boots.test/sale/${i}"><img width="300" height="200" src="/pic"></a>
      <a href="https://boots.test/sale/${i}">Boots for all seasons at half price</a></div>`;
    const hiddenSite = {
      'ordinary-slide': '<a href="/clubs" id="extra">Sponsored walk raises funds for charity</a>',
      'slide-text': '<p id="extra">The lift at East Bridge is out of service today.</p>',
      'slide-alert': '<aside id="extra" role="alert">Change at East Bridge. Platform three is closed.</aside>',
      'slide-menu': '<div id="extra" tabindex="0" aria-haspopup="menu" aria-label="Article actions">⋯</div>',
      'slide-details': '<details id="extra"><summary>Shipping disruption</summary>Check the timetable</details>',
      'slide-no-link': '<small>Sponsored</small><p id="extra">Our annual charity walk raised £1750.</p>',
    };
    const mixed = variant in hiddenSite;
    const other = !mixed ? slide(1) : variant === 'ordinary-slide' || variant === 'slide-no-link'
      ? `<div class="slide" hidden>${hiddenSite[variant]}</div>`
      : slide(1).replace('</div>', hiddenSite[variant as keyof typeof hiddenSite] + '</div>');
    try {
      await page.route(url, route => route.fulfill({contentType:'text/html', body:
        `<!doctype html><meta charset="utf-8"><style>main{width:720px}.reel{width:300px;overflow:hidden}.slide{width:300px}
        small{font:11px Arial;display:block}</style><main><h1>The daily diary</h1>${story}
        <section><h3>Around the web</h3><div class="reel">${slide(0)}${other}</div>${child}</section>${story.repeat(15)}</main>`}));
      await page.addInitScript(() => new MutationObserver(records => {
        for (const r of records) {
          const el = r.target as Element;
          if (el.querySelector('#extra') && (r.oldValue || el.getAttribute(r.attributeName!))) {
            document.documentElement.dataset.covered = 'yes';
          }
        }
      }).observe(document,{subtree:true,attributeFilter:['data-winnow','data-winnow-group'],attributeOldValue:true}));
      await page.goto(url);
      await page.waitForTimeout(1700);
      if (process.env.BOUNDARIES_DEBUG) {
        console.log(variant, await page.locator('section').evaluate(s => s.outerHTML));
        console.log(await app.sw.evaluate(async url => {
          const tab = (await chrome.tabs.query({})).find(t => t.url === url);
          const rows = await chrome.tabs.sendMessage(tab!.id!, {type: 'dump'}, {frameId: 0});
          return rows.map((r: any)=>[r.kind,r.unitTrace,r.desc?.facts?.gate,r.desc?.facts?.labelDrop,r.decision]);
        }, url));
      }
      if (variant === 'later') await page.locator('section').evaluate(s => s.insertAdjacentHTML('beforeend','<button id="extra">Save for later</button>'));
      if (variant.startsWith('later-')) {
        await expect(page.locator('section')).toBeHidden();
        const immediate = await page.evaluate(async variant => {
          const reel = document.querySelector('.reel')!;
          const el = document.createElement(variant === 'later-switch' ? 'div' : 'button');
          el.id = 'extra';
          el.setAttribute('aria-label', 'Save this story');
          if (variant === 'later-switch') {
            el.tabIndex = 0;
            el.setAttribute('role', 'switch');
            el.setAttribute('aria-checked', 'false');
          }
          el.style.cssText = 'display:block;width:40px;height:40px';
          el.onclick = () => el.setAttribute('aria-label', 'Saved');
          if (variant === 'later-replace') reel.replaceChildren(el);
          else reel.after(el);
          await new Promise(resolve => requestAnimationFrame(resolve));
          return !!el.getClientRects().length;
        }, variant);
        await expect(page.locator('#extra')).toBeVisible({ timeout: 2200 });
        expect(immediate).toBe(true);
        await page.locator('#extra').click({ timeout: 2000 });
        await expect(page.locator('#extra')).toHaveAttribute('aria-label', 'Saved');
      }
      if (mixed) await page.evaluate(() => {
        const [ad,article] = document.querySelectorAll<HTMLElement>('.slide');
        ad!.hidden = true;
        article!.hidden = false;
      });
      if (variant !== 'plain') {
        await expect(page.locator('#extra')).toBeVisible({timeout:2400});
        if (!variant.startsWith('later')) expect(await page.locator('html').getAttribute('data-covered')).toBeNull();
        if (variant === 'weather' || variant === 'later') {
          await page.locator('#extra').evaluate(b => { b.onclick = () => { b.textContent='Done'; }; });
          await page.locator('#extra').click({timeout:2500});
          await expect(page.locator('#extra')).toHaveText('Done');
        }
      } else await expect(page.locator('section')).toBeHidden({timeout:2500});
      if (!mixed) await expect(page.locator('.slide').first()).toBeHidden({timeout:2500});
    } finally { await page.close(); }
  });
}

test('a shortened paid headline replaced by a publisher link is freed before paint', async () => {
  const page = await app.context.newPage();
  try {
    await page.goto('http://journal.test:' + port + '/heading');
    await expect(page.locator('#heading')).toBeHidden();
    const state = await page.locator('.paid').first().evaluate(async card => {
      const link = card.querySelectorAll('a')[1]!;
      link.textContent = 'Holiday bargains…';
      await new Promise(requestAnimationFrame);
      const shortened = link.checkVisibility({visibilityProperty:true});
      link.href = '/read/timetable';
      link.firstChild!.nodeValue = 'Train times for the weekend';
      await new Promise(requestAnimationFrame);
      return {shortened, story:link.checkVisibility({visibilityProperty:true}),
        banner:card.querySelector('img')!.checkVisibility({visibilityProperty:true})};
    });
    expect(state).toEqual({shortened:false, story:true, banner:false});
    await expect(page.getByText('Train times for the weekend')).toBeVisible();
  } finally {
    await page.close();
  }
});

test('a fixed framed advert takes only its own close button with it', async () => {
  const path = '/framed-bar';
  for (const [kind, attrs] of Object.entries({
    own: '', menu: 'aria-haspopup="menu"', named: 'aria-label="Close player"',
    controls: 'aria-controls="reader"', external: 'form="reader"', link: 'title="More actions"',
  })) {
    pages[path] = () => `<form id="reader"></form><div class="ad-slot" id="bar"
      style="position:fixed;left:0;right:0;bottom:0;text-align:center;background:white;padding:4px">
      <span>Advertisement</span><div style="display:inline-block"><iframe width="728" height="90" title="Advertisement"
      src="http://vendor.test:${port}/offer"></iframe></div>
      <button style="position:absolute;right:8px;top:4px" ${attrs} onclick="event.preventDefault();this.textContent='Seen'">Close</button></div>`;
    const page = await app.context.newPage();
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`http://marshjournal.test:${port}${path}`);
      await expect(page.locator('#bar iframe'), kind).toBeHidden({timeout: 6500});
      if (kind === 'own') await expect(page.locator('#bar')).toBeHidden({ timeout: 1500 });
      else {
        const action = page.locator('#bar button');
        await expect(action, kind).toBeVisible();
        await action.click();
        await expect(action).toHaveText('Seen');
      }
    } finally {
      await page.close();
    }
  }
});

test('a previously decorative button that acquires a form becomes usable', async () => {
  pages['/repurpose-bar'] = () => `<form id="reader" onsubmit="event.preventDefault();this.textContent='Closed'"></form>
    <div class="ad-slot" id="bar" style="position:fixed;left:0;right:0;bottom:0;text-align:center;background:white;padding:4px">
    <span>Advertisement</span><div style="display:inline-block"><iframe width="728" height="90" title="Advertisement"
    src="http://vendor.test:${port}/offer"></iframe></div><button style="position:absolute;right:8px;top:4px">Close</button></div>`;
  const page = await app.context.newPage();
  try {
    await page.goto(`http://marshjournal.test:${port}/repurpose-bar`);
    await expect(page.locator('#bar')).toBeHidden({ timeout: 6500 });
    const action = page.locator('#bar button');
    await action.evaluate(el => el.setAttribute('form', 'reader'));
    await expect(action).toBeVisible({ timeout: 4500 });
    await action.click();
    await expect(page.locator('#reader')).toHaveText('Closed');
  } finally { await page.close(); }
});

test('a row of price offers cannot claim an ordinary link or independent control', async () => {
  const picture = '<img src="/pic" width="200" height="100" alt="">';
  const rows = ['ordinary','button','local','late'].map(mode => {
    const items = Array.from({length:4}, (_,i) => {
      const href = mode === 'local' && i === 2 ? '/news' : 'https://deals.test/?p=' + i;
      const copy = mode === 'ordinary' && i === 2 ? 'Roadworks start Monday' : 'Tents ' + (10 + i) + '% off';
      const button = mode === 'button' && i === 2 ? '<button>Show map</button>' : '';
      return `<div><a href="${href}">${picture}<p>${copy}</p></a>${button}</div>`;
    });
    return `<div style="width:960px" id="${mode}"><div style="font:11px Arial">Advertisement</div>
      <div style="display:flex;gap:8px">${items.join('')}</div></div>${story}`;
  });
  pages['/rows'] = () => rows.join('');
  const page = await app.context.newPage();
  try {
    await page.goto(`http://marshjournal.test:${port}/rows`);
    await expect(page.locator('#late')).toBeHidden({timeout: 6500});
    await page.locator('#late > div').last().evaluate(row => row.insertAdjacentHTML('beforeend','<button>Read latest story</button>'));
    await expect(page.getByText('Roadworks start Monday')).toBeVisible();
    await expect(page.getByText('Show map')).toBeVisible();
    await expect(page.locator('#local a[href="/news"]')).toBeVisible();
    await expect(page.getByText('Read latest story')).toBeVisible();
  } finally { await page.close(); }
});

test('a deferred ad inside a fixed bar does not leave a permanent spacer', async () => {
  pages['/late-strip'] = () => `<div><div class="ad-slot" id="bar"
    style="position:fixed;left:0;right:0;bottom:0;text-align:center;background:white;border-top:1px solid;padding:4px">
    <span style="font:11px Arial;display:block">Advertisement</span>
    <div style="display:inline-block"><iframe width="728" height="90" title="3rd party ad content"
    src="http://vendor.test:${port}/offer"></iframe></div>
    <button style="position:absolute;right:8px;top:4px">Close</button></div></div>`;
  const page = await app.context.newPage();
  try {
    await page.setViewportSize({width:1360,height:900});
    await page.route('**/offer', async route => {
      await page.waitForTimeout(1800);
      await route.continue();
    });
    await page.goto(`http://marshjournal.test:${port}/late-strip`);
    await expect(page.locator('#bar iframe')).toBeHidden({timeout:6500});
    await expect(page.locator('#bar')).toBeHidden({timeout:2000});
    await page.waitForTimeout(650);
    expect(await page.locator('#bar').evaluate(el => el.getBoundingClientRect().height)).toBe(0);
  } finally { await page.close(); }
});
