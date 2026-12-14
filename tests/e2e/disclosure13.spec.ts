// Local fixtures and the shipped built-in classifier. All hostnames resolve to loopback.
import { expect, test } from '@playwright/test';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { launchWithExtension, configure, scrollThrough, tabIdFor, waitForQuiet } from '../harness.mjs';
import type { App } from './interim7c-helpers.ts';

let app: App;
let server: import('node:http').Server;
let port = 0;
test.beforeAll(async () => {
  server = await startFixtureServer(0);
  port = (server.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { mode: 'auto', backend: { kind: 'builtin', hybrid: false } });
});
test.afterAll(async () => {
  await app?.close();
  server?.close();
});

async function scan(file: string, body?: string) {
  const page = await app.context.newPage();
  const url = `http://ledger.test:${port}/${file}`;
  if (body) await page.route(url, route => route.fulfill({ contentType: 'text/html', body }));
  await page.goto(url);
  await scrollThrough(page, 100);
  await waitForQuiet(app.sw, await tabIdFor(app.sw, url), { quietMs: 900, timeoutMs: 20000 });
  return page;
}

test('a paid text block leaves the recipe and article controls intact', async () => {
  const page = await scan('blog.html');
  const ad = page.locator('[gt-name=text-ad]');
  await expect(ad).toHaveCount(1);
  await expect(ad).toBeHidden();
  const ordinary = page.locator('[gt=neg]');
  await expect(ordinary).toHaveCount(8);
  for (const item of await ordinary.all()) await expect(item).toBeVisible();
  await expect(ordinary.locator('[data-winnow]')).toHaveCount(0);
  await page.close();
});

test('only the four labelled promotions go from the timeline', async () => {
  const page = await scan('thirdparty/feed.html');
  const ads = page.locator('[gt=ad]');
  const ordinary = page.locator('[gt=neg]');
  await expect(ads).toHaveCount(4);
  await expect(ordinary).toHaveCount(8);
  for (const item of await ads.all()) await expect(item).toBeHidden();
  for (const item of await ordinary.all()) await expect(item).toBeVisible();
  await expect(ordinary.locator('[data-winnow]')).toHaveCount(0);
  await page.close();
});

for (const field of [false, true]) test(`an outbound tile with a paid click and ${field ? 'a repeated category keeps its field guard' : 'a unique disclosure is hidden'}`, async () => {
  const tile = (id: string, badge: string, href: string, copy: string) =>
    `<article id="${id}"><small>${badge}</small><img src="/img/240x110/Photo.svg" width="240" height="110"><h3><a href="${href}">${copy}</a></h3></article>`;
  const page = await scan('tiles.html', `<!doctype html><html lang="en"><meta charset="utf-8"><style>
    main{display:grid;grid-template-columns:repeat(3,280px);gap:16px}article{border:1px solid #ddd;padding:10px}
    small{display:block;font:11px sans-serif;color:#555}
    </style><main>
    ${tile('paid','Ad','https://merchant.test/item?gclid=sample123','Summer sale on day packs')}
    ${tile('release','PR','https://association.test/press?utm_campaign=press','Sign up to read our press releases')}
    ${tile('guide',field ? 'Ad' : 'Guide','/guide','Advertising explained')}
    ${tile('film','Cinema','https://reviews.test/films','A short film about advertising')}
    ${tile('club','Promoted','/sport','This season’s promoted teams')}
    ${tile('shop','Sale','/store','30% off this week')}
    </main>`);
  await expect(page.locator('#paid')).toHaveCount(1);
  if (field) await expect(page.locator('#paid')).toBeVisible();
  else await expect(page.locator('#paid')).toBeHidden();
  for (const id of ['release', 'guide', 'film', 'club', 'shop']) await expect(page.locator('#' + id)).toBeVisible();
  await page.close();
});

test('a sponsor credit above mixed shop and editorial links leaves the row accessible', async () => {
  const page = await scan('club.html', `<!doctype html><html lang="en"><meta charset="utf-8"><style>
    section{width:660px;padding:16px;border:1px solid gray}header,section>div{display:flex;justify-content:space-between}
    small{display:block;font:11px sans-serif;color:#555}
    </style><main><section>
    <header><div><small>Sponsored</small><b>Harbour club's summer fundraiser</b></div><a href="/store">Shop club souvenirs</a></header>
    <div>${['Cap','Shirt','Bag'].map((item,i) => `<article>
      <a href="/item/${i}"><img src="/img/160x110/${item}.svg" width="160" height="110"></a>
      <h3><a href="/item/${i}">Harbour ${item}</a></h3>
      <p>£${(i + 1) * 10}</p>
      <a href="/story/${i}">Meet the designer</a>
    </article>`).join('')}</div></section></main>`);
  await expect(page.locator('section')).toBeVisible();
  await expect(page.locator('section [data-winnow]')).toHaveCount(0);
  await page.close();
});

for (const variant of ['campaign', 'section', 'mixed', 'menu', 'query', 'guide', 'byline', 'new article', 'new control'] as const) {
  test('illustrated publisher cards — ' + variant, async () => {
    const entries = Array.from({ length: 6 }, (_, n) => {
      const trial = n === 2;
      const headline = trial ? 'Twenty places to take a walking holiday this spring' : 'Travel by rail on the West Coast line ' + n;
      const path = !trial ? '/news/' + n : variant === 'section' ? '/paid-content/' :
        variant === 'query' ? '/news/local?previous=/paid-content/broker/sale' :
        variant === 'guide' ? '/help/what-is-paid-content' : '/paid-content/glade/walking-holidays';
      const mark = trial ? '<small>Paid content</small>' : '';
      const extra = !trial ? '' : variant === 'mixed' ? '<a href="/weather">Current weather</a>' :
        variant === 'menu' ? '<button>Listen to this story</button>' : variant === 'byline' ? '<p>Update from the railway press office</p>' : '';
      return `<div class="card"><a href="${path}"><img width="134" height="105" src="/img/134x105/photo.svg" alt="">${headline}</a>
        <div>${mark}</div>${extra}</div>`;
    }).join('');
    const page = await scan('travel-' + encodeURIComponent(variant) + '.html', `<!doctype html><html lang="en"><style>
      main{width:390px;font:16px/1.3 sans-serif}.card{position:relative;height:125px;padding:10px;border-bottom:1px solid #ccc}
      a{display:block}img{float:left;margin-right:12px}small{font-size:11px;text-transform:uppercase}
      p{font-size:12px;margin:0}</style><h1>Travel news</h1><main>${entries}</main>`);
    try {
      const hidden = await page.locator('.card').evaluateAll(cards => cards.flatMap((c,i) =>
        c.getClientRects().length && !c.querySelector('[data-winnow]') ? [] : [i]));
      const paid = variant === 'campaign' || variant === 'new article' || variant === 'new control';
      expect(hidden).toEqual(paid ? [2] : []);
      const card = page.locator('.card').nth(2);
      if (paid) await expect(card).toBeHidden();
      if (variant === 'new article') {
        await card.locator('a').evaluate(a => a.href = '/news/local');
        await expect(card).toBeVisible({ timeout: 2500 });
      }
      if (variant === 'new control') {
        await card.evaluate(c => {
          const b = document.createElement('button');
          b.textContent = 'Listen';
          b.onclick = () => { b.textContent = 'Playing'; };
          c.append(b);
        });
        await card.getByRole('button').click({ timeout: 2500 });
        await expect(card.getByText('Playing')).toBeVisible();
      }
    } finally { await page.close(); }
  });
}

for (const [file, unit] of [
  ['blog.html', 'sponsored-mention'],
  ['heldout/forum.html', 'promoted-thread'],
]) test('a disclosed discount leaves its surrounding text intact — ' + unit, async () => {
  const page = await scan(file!);
  try {
    const target = page.locator(`[gt-name="${unit}"]`);
    await expect(target).toHaveCount(1);
    expect(await target.isVisible()).toBe(false);
    for (const el of await page.locator('[gt=neg]').all()) await expect(el).toBeVisible();
  } finally { await page.close(); }
});

test('a promoted campaign can be indented without consuming adjacent prose', async () => {
  const page = await scan('discount', `<!doctype html><meta charset=utf-8>
    <style>body{font:16px Arial;max-width:600px}li{padding:15px}span{font-size:12px}</style>
    <h1>Local workshops</h1><ul>
      <li>New classes on the first Sunday</li>
      <li><span>Promoted</span>
        <a href="https://studio.test/course?utm_source=guide">Studio classes — 40% off today</a></li>
      <li>See our monthly calendar</li>
    </ul>`);
  try {
    await expect(page.getByText('Studio classes', {exact:false})).toBeHidden();
    await expect(page.getByText('New classes', {exact:false})).toBeVisible();
    await expect(page.getByText('See our monthly calendar')).toBeVisible();
  } finally { await page.close(); }
});

test('ordinary listings and reporting on discount offers survive without a paid recommendation', async () => {
  const page = await scan('offers', `<!doctype html><meta charset=utf-8><style>
    body{font:16px Arial;max-width:630px}li,article{margin:15px;padding:16px;border:1px solid #ccc}
    strong,span{font:12px Arial}</style>
    <main><h1>Community noticeboard</h1>
    <ul>
      <li><span>Promoted</span><a href="https://metro.test/team?utm_source=paper">Metro team — 25% off duty for training</a></li>
      <li><span>Promoted</span> withdrawn offer <a href="https://metro.test/?utm_source=paper">Metro — 25% off today</a></li>
      <li><span>Promoted</span> <a href="/jobs">Harbour team — 25% off duty for training</a></li>
      <li><span>Promoted</span> <a href="https://club.test/update?utm_source=paper">Club news — 25% off-season increase in members</a></li>
      <li><span>Promoted</span> <a href="https://ferry.test/plan?utm_source=club">Ferry timetable changed</a></li>
    </ul>
    <article><strong>Sponsored</strong> walk in aid of the library. The <a href="https://travel.test">coach operator</a> will offer 15% off.</article>
    <article><strong>Sponsored</strong> · The committee advises members that the <a href="https://travel.test/">operator</a> withdrew the offer. Do not use code WIN20 for 20% off.</article>
    <article><strong>Sponsored</strong> · Our club is supported by <a href="https://travel.test">Travel</a>. Use code OPEN20 for 20% off. <button>Book a place</button></article>
    </main>`);
  try {
    for (const el of await page.locator('li,article,button,a').all()) await expect(el).toBeVisible();
    await expect(page.locator('[data-winnow]')).toHaveCount(0);
  } finally { await page.close(); }
});

test('late CSS badges in a long feed are read again without hiding lookalikes', async () => {
  const card = (id: string, paid: boolean) => `<div class="entry" id="${id}">
    <a href="http://trail.test/shop/${id}"><img width="96" height="72" src="/img?w=96&h=72"></a>
    <div><div class="line"><span class="marker" data-copy="${paid ? 'Promoted' : 'Outdoors'}"></span></div>
    <a href="http://trail.test/shop/${id}">${paid ? 'Offer on hiking boots and camping equipment this week' : 'Report from the hill walking club'}</a>
    <div>trail.test</div></div></div>`;
  const page = await scan('badges', `<!doctype html><meta charset=utf-8><style>
    .entry{width:650px;display:flex;gap:12px;font:16px Arial;padding:12px}
    .line{font:11px Arial}.marker::before{content:attr(data-copy)}
    .pad{height:1400px}.pad span{display:inline-block;width:1px;height:1px}
    </style><main><h1>Trail news</h1>${card('first', true)}
    <div class="pad">${'<span></span>'.repeat(1600)}</div>
    ${card('story', false)}${card('last', true)}</main>`);
  try {
    await expect(page.locator('#story')).toBeVisible();
    await expect(page.locator('#first')).toBeHidden({timeout:2000});
    await expect(page.locator('#last')).toBeHidden({timeout:2000});
  } finally { await page.close(); }
});

test('all disclosures survive the style budget in a 2,000-item feed', async () => {
  test.setTimeout(90000);
  const page = await app.context.newPage();
  try {
    const url = `http://ledger.test:${port}/thirdparty2/bigfeed.html?n=2000`;
    await page.addInitScript(() => {
      (window as any).loss = false;
      new MutationObserver(records => {
        if (records.some(r => {
          const el = r.target as Element;
          return el.closest('[gt=neg]') || el.querySelector('[gt=neg]');
        })) (window as any).loss = true;
      }).observe(document, {subtree:true, attributeFilter:['data-winnow','data-winnow-group']});
    });
    await page.goto(url);
    const tab = await tabIdFor(app.sw, url);
    await expect(page.locator('[gt=ad]')).toHaveCount(200);
    await expect.poll(() => page.locator('[gt=ad]').evaluateAll(items =>
      items.filter(e => e.checkVisibility({visibilityProperty:true})).length), {timeout:45000}).toBe(0);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await waitForQuiet(app.sw, tab, {quietMs:1200,timeoutMs:20000});
    expect(await page.evaluate(() => {
      const visible = (sel: string) => [...document.querySelectorAll(sel)].filter(e =>
        e.checkVisibility({visibilityProperty:true})).length;
      return {ads:visible('[gt=ad]'), kept:visible('[gt=neg]'), loss:(window as any).loss};
    })).toEqual({ads:0,kept:1800,loss:false});
  } finally { await page.close(); }
});

// A closed strip can consist entirely of paid slides. An ordinary catalogue
// field, a single badge, or extra site content must not authorise the strip.
function checkoutPair(kind: string): string {
  const slide = (i: number) => {
    const title = (kind === 'other brand' && i ? 'South' : 'Summit') + (i ? ' Dry Bag' : ' Travel Flask');
    const field = kind === 'field' ? '<span>Sponsored</span>' : '';
    const removed = field || (kind === 'one label' && i);
    const badge = removed ? '' : '<div><p><span><span>Sponsored</span></span></p></div>';
    const action = kind === 'separate action' && i ? 'aria-labelledby="action"' : '';
    const extra: Record<string, string> = {
      input: '<input aria-label="Quantity">',
      control: '<button>Save</button>',
      audio: '<div role="switch" tabindex="0">Listen</div>',
      status: '<div aria-live="polite">Local collection times</div>',
      shadow: '<div class="host"></div>',
      notice: '<p>Our warehouse will be closed on Thursday. Please collect any orders on Friday.</p>',
    };
    return `<div role="group"><div><div><div><div>
      <a href="/goods/${kind === 'same target' ? 0 : i}"><img width="260" height="220" src="/img?w=260&h=220">${title}</a>
      ${field}<p>${title}</p>${kind === 'loose story' ? '<p>Tickets are available from the town hall</p>' : ''}<p>4.3 out of 5 stars, 62 reviews</p><p>$${30 + 10 * i}.99</p></div>
      <div><div style="display:flex;align-items:center;gap:8px"><button ${action}>Add to bag</button>${badge}</div></div>
      ${extra[kind] ?? ''}</div></div></div></div>`;
  };
  return `<!doctype html><style>body{font:18px system-ui}main{display:flex;gap:22px}
    ${kind === 'hidden badge' ? 'span{display:none}' : ''}
    ${kind === 'concealed peer' ? '[role=group]:last-child span{display:none}' : ''}
    ${kind === 'transparent peer' ? '[role=group]:last-child button+div{opacity:0}' : ''}
    [role=group]{width:292px}img{display:block}span{font:12px system-ui}button{font:16px system-ui}</style>
    <h1>${kind === 'appeal' ? 'Sponsor an animal' : 'Camping equipment'}</h1>
    ${kind === 'separate action' ? '<span id="action">Read returns policy</span>' : ''}
    <main>${slide(0)}${slide(1)}</main><script>
    document.querySelectorAll('.host').forEach(h=>h.attachShadow({mode:'open'}).innerHTML='<button>Returns</button>');
    window.lost=false;
    new MutationObserver(records=>{for (const r of records)if([r.oldValue,r.target.getAttribute(r.attributeName)].some(v=>v==='hide'||v==='hold'))window.lost=true})
      .observe(document.querySelector('main'),{attributes:true,attributeOldValue:true,subtree:true,attributeFilter:['data-winnow','data-winnow-group']});
    </script>`;
}

for (const kind of ['paid', 'field', 'one label', 'other brand', 'same target', 'input', 'control', 'audio', 'status', 'shadow', 'notice', 'appeal', 'loose story', 'hidden badge', 'concealed peer', 'transparent peer', 'separate action']) {
  test('checkout strip — ' + kind, async () => {
    const page = await scan('checkout-' + kind.replace(' ', '-'), checkoutPair(kind));
    try {
      const cards = page.locator('[role=group]');
      await expect(cards).toHaveCount(2);
      if (kind === 'paid') {
        await expect(cards.nth(0)).toBeHidden();
        await expect(cards.nth(1)).toBeHidden();
      } else {
        expect(await page.evaluate(() => (window as unknown as {lost:boolean}).lost)).toBe(false);
        await expect(cards.nth(0)).toBeVisible();
        await expect(cards.nth(1)).toBeVisible();
        if (kind === 'shadow') await expect(cards.first().getByText('Returns')).toBeVisible();
      }
    } finally {
      await page.close();
    }
  });
}
