// Round 7: pages rebuilt from real saved pages (scripts/fixtures/freeze.mjs: the real structure
// and geometry, placeholders for images and frames, brands and hosts renamed). Built-in model,
// automatic mode.
//
// shop-results.html is a shop's search results column (first 30 slots), with per-format
// expectations: every sponsored product card, the sponsored brand group with its heading,
// sponsored video results and the "Customers frequently viewed · Sponsored" carousel go whole;
// organic results and widgets stay. These replace the synthetic marketplace units of
// regress5's shop.html. Both video formats must be hidden whole.
import { test, expect, type Page, type Worker, type BrowserContext } from '@playwright/test';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; extensionId: string; close: () => Promise<void> };
let fixtures: import('node:http').Server;
let port = 0;

test.beforeAll(async () => {
  fixtures = await startFixtureServer(0);
  port = (fixtures.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { schema: 2, mode: 'auto', alwaysRun: [], neverRun: [], highlightOnly: false, debug: true, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
});

test.afterAll(async () => {
  await app?.close();
  fixtures?.close();
});

type Fate = 'whole' | 'part' | 'none';

async function fates(page: Page): Promise<Record<string, Fate>> {
  return page.evaluate(() => {
    const H = '[data-winnow="hide"],[data-winnow="hold"]';
    const out: Record<string, Fate> = {};
    // The frozen root (the results column or list): never hidden, nor anything between it and a unit.
    const root = document.querySelector('body > div > *')!;
    out.root = root.closest(H) ? 'whole' : 'none';
    for (const el of document.querySelectorAll<HTMLElement>('[data-t]')) {
      const t = el.getAttribute('data-t')!;
      if (el.closest(H)) out[t] = 'whole';
      else if (!el.querySelector(H)) out[t] = 'none';
      else {
        // Whole when every visible text and image inside is under a hidden element.
        // A CSS-hidden tracking pixel still has height. Conversely an
        // uncovered player or purchase control is a visible fragment.
        const left = [...el.querySelectorAll<HTMLElement>('img, h2, a, video, button, input, [role=button]')].filter(x =>
          !x.closest(H) && x.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
          x.getBoundingClientRect().height > 0 && x.getBoundingClientRect().width > 0);
        out[t] = left.length ? 'part' : 'whole';
      }
    }
    return out;
  });
}

async function open(file: string, host: string): Promise<Page> {
  const page = await app.context.newPage();
  const u = `http://${host}:${port}/real7/${file}`;
  await page.goto(u);
  const tabId = await tabIdFor(app.sw, u);
  for (let y = 0; y < 3; y++) {
    await page.mouse.wheel(0, 2500);
    await page.waitForTimeout(500);
  }
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(1500);
  await waitForQuiet(app.sw, tabId, { timeoutMs: 60000 });
  return page;
}

let shop: Record<string, Fate> = {};
const of = (prefix: string) => Object.entries(shop).filter(([k]) => k.replace(/\d+$/, '') === prefix);

test('streamed grid keeps each title with its product until the card can be judged whole', async () => {
  const page = await app.context.newPage();
  try {
    await page.addInitScript(() => {
      const partial: string[] = [];
      Object.assign(window, { partial });
      new MutationObserver(records => {
        for (const r of records) {
          const el = r.target as Element;
          const card = el.closest('[data-t^="card"]');
          if (card && card !== el && el.matches('[data-winnow=hide],[data-winnow=hold]') &&
              !card.closest('[data-winnow=hide],[data-winnow=hold]') && el.querySelector('h2'))
            partial.push(card.getAttribute('data-t')!);
        }
      }).observe(document, { subtree: true, attributeFilter: ['data-winnow'] });
    });
    const u = `http://www.riverline-market.test:${port}/real7/shop-results.html?splitGrid`;
    await page.goto(u);
    await waitForQuiet(app.sw, await tabIdFor(app.sw, u), { timeoutMs: 60000 });
    const result = await fates(page);
    expect(await page.evaluate(() => (window as any).partial)).toEqual([]);
    expect(result).toMatchObject({ card3: 'whole', card4: 'whole', card5: 'whole', org6: 'none' });
  } finally {
    await page.close();
  }
});

test.describe('shop results rebuilt from a real page', () => {
  test.beforeAll(async () => {
    const page = await open('shop-results.html', 'www.riverline-market.test');
    shop = await fates(page);
    console.log('shop fates', JSON.stringify(shop));
    await page.close();
  });

  test('nothing larger than a unit is hidden: the results column stays', () => {
    expect(shop.root).toBe('none');
  });

  test('organic results and widgets stay', () => {
    const org = of('org');
    expect(org.length).toBeGreaterThan(10);
    for (const [k, f] of org) expect(f, k).toBe('none');
  });

  test('every sponsored product card goes whole', () => {
    const c = of('card');
    expect(c.length).toBeGreaterThanOrEqual(10);
    for (const [k, f] of c) expect(f, k).toBe('whole');
  });

  test('the sponsored brand group goes whole, heading included', () => {
    const g = of('group');
    expect(g.length).toBeGreaterThanOrEqual(1);
    for (const [k, f] of g) expect(f, k).toBe('whole');
  });

  test('sponsored video results go whole', () => {
    const v = of('video');
    expect(v.length).toBeGreaterThanOrEqual(2);
    for (const [k, f] of v) expect(f, k).toBe('whole');
  });

  test('the "Customers frequently viewed · Sponsored" carousel goes whole', () => {
    const c = of('cfv');
    expect(c.length).toBe(1);
    expect(c[0]![1]).toBe('whole');
  });
});

// search-results.html: a search results list with a paid product carousel and a block of
// paid text results among organic results. shopping-tab.html: a shopping tab with a
// "Shop … · Sponsored" carousel (with its "About our ads" icon) above the organic product
// grid, and a second sponsored carousel below it. The unlabelled offers carousel (unl) is
// not asserted.
let serp: Record<string, Fate> = {};
let tab: Record<string, Fate> = {};
const in_ = (o: Record<string, Fate>, prefix: string) => Object.entries(o).filter(([k]) => k.replace(/\d+$/, '') === prefix);

test.describe('search results rebuilt from a real page', () => {
  test.beforeAll(async () => {
    const page = await open('search-results.html', 'www.seekwell.test');
    serp = await fates(page);
    console.log('serp fates', JSON.stringify(serp));
    await page.close();
  });
  test('nothing larger than a unit is hidden: the results list stays', () => {
    expect(serp.root).toBe('none');
  });
  test('organic results stay', () => {
    const org = in_(serp, 'org');
    expect(org.length).toBeGreaterThanOrEqual(5);
    for (const [k, f] of org) expect(f, k).toBe('none');
  });
  test('the paid product carousel goes whole', () => {
    for (const [k, f] of in_(serp, 'adcarousel')) expect(f, k).toBe('whole');
  });
  test('the paid text results go whole', () => {
    for (const [k, f] of in_(serp, 'adtext')) expect(f, k).toBe('whole');
  });
});

test('a second search result can refresh independently of its collapsed neighbour', async () => {
  const page = await open('search-results.html', 'www.seekwell.test');
  try {
    const pair = page.locator('[data-t=adtext6] ul > li');
    await expect(pair).toHaveCount(2);
    await expect(pair.first()).toHaveAttribute('data-winnow', 'hide');
    await pair.last().evaluate(node => {
      const copy = node.cloneNode(true) as HTMLElement;
      for (const el of [copy, ...copy.querySelectorAll('*')]) {
        for (const a of [...el.attributes]) if (a.name.startsWith('data-winnow')) el.removeAttribute(a.name);
      }
      node.replaceWith(copy);
    });
    await expect(pair.last()).toHaveAttribute('data-winnow', /^(hide|hold)$/, {timeout:8000});
    // Same place and geometry, now a publisher result. A neighbour's
    // disclosure must never be inherited, even for a single frame.
    await pair.last().evaluate(node => {
      const news = document.createElement('li');
      news.style.height = '250px';
      news.innerHTML = '<h2><a href="/reports">How we review headphones</a></h2><p>Our testing process and accessibility policy.</p>';
      news.querySelector('a')!.onclick = e => { e.preventDefault(); news.dataset.click = String(e.isTrusted); };
      const audit = new MutationObserver(events => {
        if (events.some(e => (news.contains(e.target) || e.target.contains(news)) &&
          [e.oldValue, (e.target as Element).getAttribute(e.attributeName!)].some(v => v === 'hold' || v === 'hide')))
          news.dataset.lost = 'yes';
      });
      audit.observe(document,{subtree:true,attributes:true,attributeOldValue:true,attributeFilter:['data-winnow','data-winnow-group']});
      node.replaceWith(news);
    });
    await page.waitForTimeout(1600);
    await pair.last().getByRole('link', {name:'How we review headphones'}).click({ timeout: 3500 });
    await expect(pair.last()).toHaveAttribute('data-click', 'true');
    expect(await pair.last().getAttribute('data-lost')).toBeNull();
    await expect(pair.first()).toBeHidden();
  } finally { await page.close(); }
});

test.describe('shopping tab rebuilt from a real page', () => {
  test.beforeAll(async () => {
    const page = await open('shopping-tab.html', 'www.seekwell.test');
    tab = await fates(page);
    console.log('tab fates', JSON.stringify(tab));
    await page.close();
  });
  test('nothing larger than a unit is hidden: the results container stays', () => {
    expect(tab.root).toBe('none');
  });
  test('the organic product grid, its cards and related searches stay', () => {
    expect(in_(tab, 'gridcard').length).toBeGreaterThanOrEqual(6);
    for (const p of ['grid', 'gridcard', 'org']) for (const [k, f] of in_(tab, p)) expect(f, k).toBe('none');
  });
  test('the sponsored carousels go whole, headings included', () => {
    const c = in_(tab, 'adcarousel');
    expect(c.length).toBe(2);
    for (const [k, f] of c) expect(f, k).toBe('whole');
  });
});

// shop-results-ja.html: the same shop's Japanese results column ("スポンサー" labels, a
// "よく閲覧される商品 · スポンサー" carousel). Replaces regress5's synthetic Japanese card.
let ja: Record<string, Fate> = {};

test.describe('Japanese shop results rebuilt from a real page', () => {
  test.beforeAll(async () => {
    const page = await open('shop-results-ja.html', 'www.kawabe-ichiba.test');
    ja = await fates(page);
    if (process.env.BOUNDARIES_DEBUG) console.log('LEFT', await page.evaluate(() => {
      const reel = document.querySelector('[data-t^=cfv]')!;
      return [...reel.querySelectorAll<HTMLElement>('img,h2,a,video,button,input,[role=button]')].filter(e =>
        e.checkVisibility({visibilityProperty:true,opacityProperty:true}) && e.offsetWidth && e.offsetHeight)
        .slice(0,12).map(e => e.outerHTML.slice(0,170));
    }));
    console.log('ja fates', JSON.stringify(ja));
    await page.close();
  });
  test('nothing larger than a unit is hidden; organic results stay', () => {
    expect(ja.root).toBe('none');
    const org = in_(ja, 'org');
    expect(org.length).toBeGreaterThan(10);
    for (const [k, f] of org) expect(f, k).toBe('none');
  });
  test('every sponsored product card goes whole', () => {
    const c = in_(ja, 'card');
    expect(c.length).toBeGreaterThanOrEqual(10);
    for (const [k, f] of c) expect(f, k).toBe('whole');
  });
  test('the "よく閲覧される商品 · スポンサー" carousel goes whole', () => {
    const c = in_(ja, 'cfv');
    expect(c.length).toBe(1);
    expect(c[0]![1]).toBe('whole');
  });
});

for (const language of ['', '-ja']) test('a streamed carousel keeps its heading until its products arrive ' + (language || 'en'), async () => {
  const page = await app.context.newPage();
  try {
    await page.addInitScript(() => {
      const lost: string[] = [];
      Object.assign(window,{lost});
      new MutationObserver(ms => {
        for (const m of ms) {
          const el = m.target as HTMLElement;
          const reel = el.closest('[data-t^=cfv]');
          if (!reel || reel === el || !el.querySelector('h2') || el.querySelector('img') ||
              !el.matches('[data-winnow=hide],[data-winnow=hold]')) continue;
          lost.push([document.readyState,el.tagName,el.className,reel.querySelectorAll('img').length,
            el.parentElement?.querySelectorAll('ol,ul,[role=list]').length].join(':'));
        }
      }).observe(document, {subtree:true, attributeFilter:['data-winnow']});
    });
    const url = `http://www.riverline-market.test:${port}/real7/shop-results${language}.html?splitCarousel`;
    await page.goto(url);
    await waitForQuiet(app.sw, await tabIdFor(app.sw,url), {timeoutMs:60000});
    const cards = await fates(page);
    expect(await page.evaluate(() => (window as unknown as {lost:string[]}).lost)).toEqual([]);
    expect(in_(cards,'cfv').map(([,f])=>f)).toEqual(['whole']);
    expect(in_(cards,'org').filter(([,f])=>f!=='none')).toEqual([]);
  } finally {await page.close()}
});

// An ad menu may contain a non-content link. Adding one genuine local
// destination to the same unit must still protect the publisher's link.
for (const redirected of [false,true]) for (const href of ['/guide', '#guide', 'https://editor.test/identity'])
test('a shopping carousel cannot absorb a reading link to ' + href + (redirected ? ' with external menu' : ''), async () => {
  const page = await app.context.newPage();
  const url = `http://www.seekwell.test:${port}/real7/shopping-tab.html`;
  try {
    let externalMenu = false;
    await page.route(url, async route => {
      const response = await route.fetch({url: url.replace("www.seekwell.test", "127.0.0.1")});
      const source = await response.text();
      // A redirect parameter can disclose a different host for each
      // menu entry without changing the links of any product.
      const menus = redirected ? source.replaceAll('/ck/a?', '/ck/a?url=https%3A%2F%2Fdisclosures.test%2Fabout&') : source;
      externalMenu = menus !== source;
      const guide = href.startsWith('https:')
        ? `<a hidden id="publisher-guide" href="${href}">A guide to advertiser identity checks</a>`
        : `<a id="publisher-guide" href="${href}">Headphone buying guide</a>`;
      const body = menus.replace(/data-t="adcarousel1"[^>]*>/, header => header + guide);
      await route.fulfill({response, body});
    });
    await page.addInitScript(() => {
      Object.assign(window, {lost:false});
      new MutationObserver(ms => {
        for (const m of ms) {
          const el = m.target as Element;
          if ((el.id === 'publisher-guide' || el.querySelector('#publisher-guide')) &&
              [m.oldValue,el.getAttribute(m.attributeName!)].some(v => v === 'hide' || v === 'hold'))
            Object.assign(window,{lost:true});
        }
      }).observe(document,{subtree:true,attributeOldValue:true,attributeFilter:['data-winnow','data-winnow-group']});
    });
    await page.goto(url);
    expect(externalMenu).toBe(redirected);
    await waitForQuiet(app.sw,await tabIdFor(app.sw,url),{timeoutMs:60000});
    const guide = page.locator('#publisher-guide');
    await expect(guide).toHaveCount(1);
    if (href.startsWith('https:')) await guide.evaluate(e => e.removeAttribute('hidden'));
    await expect(guide).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as {lost:boolean}).lost)).toBe(false);
    expect((await fates(page)).adcarousel12).toBe('whole');
  } finally { await page.close() }
});

for (const update of ['inserted','reused'] as const) test('a reading link ' + update + ' after the carousel is hidden reopens its own row', async () => {
  const page = await open('shopping-tab.html', 'www.seekwell.test');
  try {
    expect((await fates(page)).adcarousel1).toBe('whole');
    await page.evaluate(update => {
      const row = document.querySelector('[data-t=adcarousel1]')!;
      const link = update === 'inserted' ? document.createElement('a') :
        Array.from(row.querySelectorAll('a')).find(a => a.textContent?.trim() === 'Ad settings')!;
      link.href='/news/sound';
      link.textContent='Hearing protection advice';
      link.id='new-advice';
      // The closed settings menu has zero inherited line height, even on
      // a page with no extension. Give the new action real geometry.
      link.setAttribute('style','display:block;position:relative;visibility:visible;color:black;z-index:2;font:16px/24px sans-serif');
      link.addEventListener('click', e => {
        e.preventDefault();
        if (e.isTrusted) link.dataset.opened = 'yes';
      });
      if (update === 'inserted') row.prepend(link);
      else {
        for (let e = link.parentElement; e && e !== row; e = e.parentElement) {
          e.style.display='block';
          e.style.visibility='visible';
        }
      }
    }, update);
    await expect(page.locator('#new-advice')).toBeVisible({timeout:4000});
    await waitForQuiet(app.sw,await tabIdFor(app.sw,page.url()),{timeoutMs:30000});
    await expect(page.locator('#new-advice')).toBeVisible();
    await page.locator('#new-advice').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#new-advice')).toHaveAttribute('data-opened','yes',{timeout:2500});
    expect((await fates(page)).adcarousel12).toBe('whole');
  } finally { await page.close() }
});
