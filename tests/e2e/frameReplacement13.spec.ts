// An embedded provider can reuse one document after its original offer has
// lost layout. Frame URLs, outer captions and the size of the slot stay put.
import { expect, test, type BrowserContext, type Frame, type Page, type Worker } from '@playwright/test';
import { configure, launchWithExtension } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
const image = '<img src="/image" width="300" height="115" alt="The pier">';
const privacy = '<a href="http://consent.test/info">Your privacy matters</a>';
const waiting = '<b>Local news</b>' + image + '<div>Loading stories…</div>' + privacy;
const offer = '<a style="display:block;width:300px;height:245px" href="http://merchant.test/offer">' + image + 'Shop now</a>';
const control = '<button>Read our local weather forecast</button>';
const feed = ['The pier reopens this Sunday', 'Ferries move to the west quay', 'Extra late buses for the festival']
  .map((title, i) => '<a href="/article/' + i + '" style="display:block;height:' + (i ? 48 : 140) + 'px">' +
    (i ? '' : image) + title + '</a>').join('');
const press = feed.replaceAll('href="/', 'href="http://press.test/');
const slot = (id: string, src: string) => '<section id="' + id + '"><span>Advertisement</span>' +
  '<iframe width="300" height="250" src="http://feed.test/' + src + '"></iframe></section>';
const intro = '<!doctype html><meta charset=utf-8><style>body{width:850px;font:16px Georgia;margin:auto}' +
  'section{margin:15px;padding:8px;border:1px solid #ccc}span{display:block;font:11px Arial}</style><h1>Harbour Review</h1>';
const article = '<p>Timetables for summer sailings will be available next week from the visitor centre by the ferry terminal.</p>'.repeat(14);

test.beforeAll(async () => {
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { mode: 'auto', backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => { await app?.close(); });

async function check(first: string, verify: (page: Page, frame: Frame) => Promise<void>, nested = false) {
  const page = await app.context.newPage();
  try {
    await page.setViewportSize({ width: 1150, height: 800 });
    await page.addInitScript(() => {
      if (window !== window.top) return;
      document.addEventListener('DOMContentLoaded', () => {
        const target = document.querySelector('#test')!;
        new MutationObserver(records => {
          for (const record of records) {
            const el = record.target as Element;
            if ((target.contains(el) || el.contains(target)) && (el.hasAttribute(record.attributeName!) || record.oldValue))
              target.setAttribute('data-marked', 'yes');
          }
        }).observe(document, { subtree: true, attributeOldValue: true, attributeFilter: ['data-winnow', 'data-winnow-group'] });
      });
    });
    await page.route('**/*', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/image') return route.fulfill({ contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="115"><rect width="300" height="115" fill="#568"/></svg>' });
      const body = path === '/page' ? intro + slot('test', nested ? 'holder' : 'content') + slot('paid', 'advert') + article :
        '<!doctype html><meta charset=utf-8><body style="margin:0;font:16px Arial"><div id="panel">' +
        (path === '/holder' ? '<iframe style="border:0" width="300" height="250" src="http://agency.test/content"></iframe>' :
          path === '/content' ? first : offer) + '</div>' +
        '<script>document.addEventListener("click",e=>{e.preventDefault();if(e.isTrusted)e.target.closest("a,button").dataset.used="yes"})</script>';
      return route.fulfill({ contentType: 'text/html', body });
    });
    await page.goto('http://harbour.test/page');
    const frame = page.frames().find(f => f.url().endsWith('/content'))!;
    await verify(page, frame);
    await expect(page.locator('#paid iframe')).toBeHidden({ timeout: 6500 });
    await expect(page.locator('h1')).toBeVisible();
  } finally { await page.close(); }
}

async function replace(frame: Frame, body: string) {
  await frame.evaluate(html => { document.getElementById('panel')!.innerHTML = html; }, body);
}

async function usable(page: Page, frame: Frame) {
  await expect(page.locator('#test iframe')).toBeVisible({ timeout: 6500 });
  const target = frame.locator('a,button').first();
  await target.click({ timeout: 3000 });
  await expect(target).toHaveAttribute('data-used', 'yes');
}

for (const [name, final] of Object.entries({ 'provider news': feed, 'syndicated news': press, 'an independent button': control })) {
  test('a hidden offer replaced by ' + name + ' becomes usable', async () => {
    await check(offer, async (page, frame) => {
      await expect(page.locator('#test iframe')).toBeHidden({ timeout: 6000 });
      await replace(frame, final);
      await usable(page, frame);
    });
  });
}

test('another merchant, ad controls and redirect links do not reopen a hidden offer', async () => {
  await check(offer, async (page, frame) => {
    const slot = page.locator('#test iframe');
    await expect(slot).toBeHidden({ timeout: 6000 });
    const redirected = feed.replaceAll('href="/', 'href="/click?target=https%3A%2F%2Fmerchant.test%2F');
    for (const html of [
      offer.replace('merchant.test', 'second.test') + '<button>Why this ad?</button>',
      redirected,
      press + '<button>Shop now</button>',
    ]) {
      await replace(frame, html);
      await page.waitForTimeout(1150);
      await expect(slot).toBeHidden();
    }
  });
});

test('a nested offer can yield to the provider after timed reports stop', async () => {
  await check(offer, async (page, frame) => {
    await expect(page.locator('#test iframe')).toBeHidden({ timeout: 6000 });
    await page.waitForTimeout(11000);
    await replace(frame, feed);
    await usable(page, frame);
  }, true);
});

for (const [name, start] of Object.entries({
  'a heading before the loading message': waiting,
  'a privacy link before the loading message': privacy + image + '<div>Loading stories…</div>',
  'a different service link while fetching': image + 'Fetching the latest stories…<a href="http://service.test/info">About this provider</a>',
  'a stand-alone privacy notice': image + privacy,
})) {
  test('the frame stays usable with ' + name, async () => {
    await check(start, async (page, frame) => {
      await page.waitForTimeout(2500);
      await replace(frame, feed);
      await page.waitForTimeout(1800);
      await usable(page, frame);
      await expect(page.locator('#test')).not.toHaveAttribute('data-marked', 'yes');
    });
  });
}

test('a loading panel can become a paid offer, then a retained space can become a button', async () => {
  await check(waiting, async (page, frame) => {
    await page.mouse.move(730, 570);
    await page.mouse.wheel(0, 65);
    await page.waitForTimeout(2250);
    await expect(page.locator('#test')).not.toHaveAttribute('data-marked', 'yes');
    await replace(frame, offer);
    await expect(page.locator('#test iframe')).toBeHidden({ timeout: 6500 });
    expect(await frame.evaluate(() => document.body.getClientRects().length)).toBeGreaterThan(0);
    await page.waitForTimeout(11000);
    await replace(frame, control);
    await usable(page, frame);
  });
});

test('a rotating slot yields to live radio and rechecks the returning offer after timed reports stop', async () => {
  await check(offer, async (page, frame) => {
    const slot = page.locator('#test iframe');
    const radio = '<main><h2>Harbour radio</h2><button>Listen live</button></main>';
    await expect(slot).toBeHidden({ timeout: 6000 });
    await replace(frame, radio);
    await usable(page, frame);
    // Move focus back to the story. An active frame is always protected.
    await page.locator('h1').click();
    await frame.waitForFunction(() => performance.now() > 11000, undefined, { polling: 200 });
    // A paid link arriving alongside the live station is not a clean rotation.
    await replace(frame, radio + offer);
    await page.waitForTimeout(1350);
    await usable(page, frame);
    await page.locator('h1').click();
    expect(await slot.evaluate(el => document.activeElement === el)).toBe(false);
    await replace(frame, offer);
    await expect(slot).toBeHidden({ timeout: 2200 });
    await replace(frame, radio);
    await usable(page, frame);
  });
});

test('a radio control beside an offer is usable through the scheduled frame reports', async () => {
  await check('<button>Listen live</button>' + offer, async (page, frame) => {
    await frame.waitForFunction(() => performance.now() > 4800, undefined, { polling: 200 });
    await usable(page, frame);
    await expect(page.locator('#test')).not.toHaveAttribute('data-marked', 'yes');
  });
});

test('a reader who has stayed inside a rotating frame keeps focus protection', async () => {
  await check(offer, async (page, frame) => {
    const slot = page.locator('#test iframe');
    await expect(slot).toBeHidden({ timeout: 6000 });
    await replace(frame, control);
    await usable(page, frame);
    await replace(frame, offer);
    await page.waitForTimeout(2300);
    expect(await slot.evaluate(el => document.activeElement === el)).toBe(true);
    await expect(slot).toBeVisible();
  });
});

// DOM reuse and a new document in the same browsing context are different.
// The previous merchant report must never decide a new document.
for (const change of ['src', 'srcdoc'] as const) {
  test('a fresh document in a hidden frame can run its own controls via ' + change, async () => {
    await check(offer, async page => {
      const frame = page.locator('#test iframe');
      await expect(frame).toBeHidden({ timeout: 6500 });
      const body = control + '<script>document.querySelector("button").onclick=e=>{if(e.isTrusted)e.target.textContent="Sunny"}</script>';
      if (change === 'src') await page.route('**/forecast', r => r.fulfill({contentType:'text/html',body}));
      await frame.evaluate((el, args) => el.setAttribute(args[0]!, args[1]!),
        [change, change === 'src' ? 'http://weather.test/forecast' : body]);
      const forecast = page.frameLocator('#test iframe').getByRole('button');
      await expect(forecast).toBeVisible({ timeout: 4500 });
      await forecast.click();
      await expect(forecast).toHaveText('Sunny');
    });
  });
}

test('an offer returning after a complete audio feature is rechecked only once the player is gone', async () => {
  await check(offer, async (page, frame) => {
    const slot = page.locator('#test iframe');
    const show = '<audio controls aria-label="Weekly report"></audio><button>Read transcript</button>';
    await expect(slot).toBeHidden({ timeout:6000 });
    await replace(frame, show);
    await usable(page, frame);
    await page.locator('h1').click();
    await frame.waitForFunction(() => performance.now() > 10500, undefined, {polling:200});
    await replace(frame, show + offer);
    await page.waitForTimeout(650);
    await usable(page, frame);
    await page.locator('h1').click();
    await replace(frame, offer);
    await expect(slot).toBeHidden({timeout:3000});
    await replace(frame, show);
    await usable(page, frame);
  });
});

// A provider can remove its own bootstrap script before the first
// measurement. A loaded frame with just a link and an image may still
// be in the middle of constructing the publisher's navigation.
for (const stage of ['loading', 'delayed navigation', 'after offer'] as const) {
  test('a picture-only frame changes to a publisher timetable — ' + stage, async () => {
    const page = await app.context.newPage();
    try {
      const timetable = '<a href="http://library.test/hours">Sunday hours</a><button>View timetable</button>';
      const picture = '<a href="http://merchant.test/go"><img width="600" height="180" src="/picture"></a>';
      const bootstrap = '<script>addEventListener("load", () => setTimeout(() => { document.body.innerHTML = ' +
        JSON.stringify(timetable) + ' }, ' + (stage === 'loading' ? 160 : 480) + ')); document.currentScript.remove()</script>';
      await page.route('**/*', route => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/picture') return route.fulfill({ contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="180"><rect width="600" height="180" fill="#096"/></svg>' });
        const body = path === '/story' ? intro + '<section id="box" style="width:608px;height:214px"></section>' + article :
          '<!doctype html><body style="margin:0">' + picture + (stage === 'after offer' ? '' : bootstrap);
        return route.fulfill({ contentType: 'text/html', body });
      });
      await page.goto('http://library.test/story');
      await page.waitForTimeout(550);
      await page.evaluate(() => {
        const box = document.querySelector('#box')!;
        new MutationObserver(records => {
          if (records.some(r => (box.contains(r.target) || r.target.contains(box)) &&
              (r.oldValue || (r.target as Element).hasAttribute(r.attributeName!)))) {
            box.setAttribute('data-ever-hidden', 'yes');
          }
        }).observe(document, { subtree: true, attributeOldValue: true, attributeFilter: ['data-winnow', 'data-winnow-group'] });
        box.innerHTML = '<small>Advertisement</small><iframe width="600" height="180" title="Advertisement" src="http://provider.test/board"></iframe>';
      });
      const slot = page.locator('#box iframe');
      await expect(slot).toBeAttached();
      const child = page.frameLocator('#box iframe');
      if (stage === 'after offer') {
        await expect(slot).toBeHidden({ timeout: 6500 });
        await child.locator('body').evaluate((body, html) => { body.innerHTML = html; }, timetable);
      }
      const target = child.getByRole('button', { name: 'View timetable' });
      await expect(target).toBeVisible({ timeout: 4500 });
      await target.evaluate(el => el.addEventListener('click', e => {
        if (e.isTrusted) el.setAttribute('data-used', 'yes');
      }));
      await target.click({ timeout: 2500 });
      await expect(target).toHaveAttribute('data-used', 'yes');
      await page.waitForTimeout(1200);
      await expect(slot).toBeVisible();
      if (stage !== 'after offer') await expect(page.locator('#box')).not.toHaveAttribute('data-ever-hidden', 'yes');
    } finally { await page.close(); }
  });
}
