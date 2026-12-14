import { expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { configure, launchWithExtension, tabIdForPage, waitForQuiet } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
test.beforeAll(async () => {
  app = await launchWithExtension({ headless: true, offline: true, mapAll: true });
  await configure(app.sw, { mode: 'auto', backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => { await app?.close(); });

const ticket = `<article id="ticket"><small>Sponsored</small><h3>Evening cruise</h3>
  <p>Blue Finch · 25% off return tickets</p>
  <button aria-label="View deal for Evening cruise">View deal</button>
  <button aria-label="Save Evening cruise">Save</button></article>`;
const hire = `<article id="hire"><small>Ad</small><h3>Bike hire</h3>
  <p>Hilltop Ltd — Reserve your electric bicycle</p>
  <div><a href="https://cycles.test/rent">See offer</a>
  <button aria-label="Bookmark Bike hire">Bookmark</button></div></article>`;
const local = (title: string) => `<article><small>Local guide</small><h3>${title}</h3>
  <p>Free maps from the visitor centre</p><button>Directions</button>
  <button aria-label="Save ${title}">Save</button></article>`;
const listings = (first: string, second = '') => `<!doctype html><meta charset="utf-8">
  <style>body{margin:auto;max-width:850px;font:16px/1.3 sans-serif}
  section{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:12px}
  article{padding:12px;border:1px solid}small{display:block;font-size:12px}
  h3,p{margin:12px 0}button{padding:6px}</style>
  <main><h1>Day trips</h1><section>${local('Bird hide')}${first}${local('Rock pools')}
  ${second}${local('Towpath')}</section><output></output></main>
  <script>document.onclick = e => {
    if (e.isTrusted && e.target.matches('button'))
      document.querySelector('output').textContent = e.target.ariaLabel || e.target.textContent
  }</script>`;

async function visit(html: string, run: (page: Page) => Promise<void>, width?: number) {
  const page = await app.context.newPage();
  try {
    if (width) await page.setViewportSize({ width, height: 960 });
    await page.route('**/*', route => route.request().resourceType() === 'document'
      ? route.fulfill({ contentType: 'text/html', body: html }) : route.abort());
    await page.addInitScript(() => {
      const seen = new Set<string>();
      (window as any).loss = seen;
      new MutationObserver(records => {
        for (const r of records) {
          const node = r.target as Element;
          if (!r.oldValue && !node.hasAttribute(r.attributeName!)) continue;
          const item = node.closest('article');
          if (item) seen.add(item.id || 'local');
          else if (node.querySelector('article')) seen.add('ancestor');
        }
      }).observe(document, { subtree: true, attributeOldValue: true, attributeFilter: ['data-winnow', 'data-winnow-group'] });
    });
    await page.goto('https://outings.test/routes');
    await waitForQuiet(app.sw, await tabIdForPage(app.sw, page), { quietMs: 850, timeoutMs: 12000 });
    await run(page);
  } finally { await page.close(); }
}

test('only the two offers disappear, and a reassigned bookmark restores its whole card', async () => {
  await visit(listings(ticket, hire), async page => {
    await expect(page.locator('article:visible h3')).toHaveText(['Bird hide', 'Rock pools', 'Towpath']);
    await expect(page.locator('#ticket')).toBeHidden();
    await expect(page.locator('#hire')).toBeHidden();
    expect(await page.evaluate(() => [...(window as any).loss].sort())).toEqual(['hire', 'ticket']);
    await page.getByRole('button', { name: 'Save Rock pools' }).click();
    await expect(page.locator('output')).toHaveText('Save Rock pools');
    await page.locator('#ticket button').last().evaluate(b => b.setAttribute('aria-label', 'Save itinerary'));
    await expect(page.locator('#ticket')).toBeVisible();
    await page.getByRole('button', { name: 'Save itinerary' }).click();
    await expect(page.locator('output')).toHaveText('Save itinerary');
    await expect(page.locator('#hire')).toBeHidden();
  });
});

test('short button offer without a link, picture or bookmark', async () => {
  const short = `<article id="ticket"><small>Ad</small><h3>Boots</h3>
    <p>Peak Gear | 30% off boots</p><button>Shop now</button></article>`;
  await visit(listings(short), async page => {
    await expect(page.locator('#ticket')).toBeHidden();
    expect(await page.evaluate(() => [...(window as any).loss])).toEqual(['ticket']);
  });
});

// Supply an independent discovery route too. A slot name or a high model
// score must never give the offer ownership of the site's controls.
const named = ticket.replace('<article', '<article class="ad-slot"');
for (const [name, html] of Object.entries({
  'generic bookmark': listings(named.replace(' aria-label="Save Evening cruise"', '')),
  'wrong bookmark': listings(named.replace('Save Evening cruise', 'Save Rock pools')),
  'different visible action': listings(named.replace('>View deal', '>See details')),
  'different accessible action': listings(named.replace('View deal for Evening cruise', 'Open itinerary')),
  'hidden ancillary control': listings(named.replace('</article>', '<button hidden>Manage account</button></article>')),
  'loose words': listings(named.replace('</p>', '</p> Last ferry leaves at six.')),
  'extra control': listings(named.replace('</article>', '<button aria-label="Print map">↗</button></article>')),
  'external target': listings(named.replace('<button', '<button aria-controls="routes"')),
  'unbranded discount': listings(named.replace('Blue Finch · ', '')),
  'reported discount': listings(named.replace('25% off', 'How we found 25% off')),
  'fundraiser': listings(named).replace('Day trips', 'Fundraising for the winter shelter'),
  'status role': listings(named.replace('<small>', '<small role="status">')),
  'varying field': listings(ticket).replace('Local guide', 'Upcoming'),
  'sponsorship field': listings(ticket).replaceAll('Local guide', 'Awaiting sponsorship'),
  'donation action nearby': listings(named).replace('Directions', 'Donate'),
  'public booking': listings(hire.replace('Hilltop Ltd', 'Town Library')),
  'local action': listings(hire.replace('https://cycles.test/rent', '/routes/rent')),
  'unrelated link': listings(hire.replace('</article>', '<a href="/map">Map</a></article>')),
})) test('keeps the entire card with ' + name, async () => {
  await visit(html, async page => {
    await expect(page.locator('article:visible')).toHaveCount(4);
    const button = page.locator('article[id] button').first();
    const printed = await button.evaluate(b => b.getAttribute('aria-label') || b.textContent);
    await button.click();
    await expect(page.locator('output')).toHaveText(printed!);
    expect(await page.evaluate(() => [...(window as any).loss])).toEqual([]);
  });
});

for (const change of ['fundraiser', 'removed neighbours', 'reordered neighbours']) {
  test('rechecks text offer context after ' + change, async () => {
    await visit(listings(ticket), async page => {
      const card = page.locator('#ticket');
      await expect(card).toBeHidden();
      await page.evaluate(kind => {
        const list = document.querySelector('section')!;
        const peers = [...list.querySelectorAll('article:not(#ticket)')];
        if (kind === 'fundraiser') document.querySelector('h1')!.textContent = 'Fundraiser for the lifeboats';
        else if (kind === 'removed neighbours') peers.slice(1).forEach(el => el.remove());
        else list.prepend(peers.at(-1)!);
      }, change);
      if (change === 'reordered neighbours') {
        await page.waitForTimeout(1200);
        await expect(card).toBeHidden();
      } else {
        await expect(card).toBeVisible({timeout: 3000});
        await card.getByRole('button').last().click({timeout: 2000});
        await expect(page.locator('output')).toHaveText('Save Evening cruise');
      }
    });
  });
}

const reservation = (byline: string, claim = 'Reserve your place on the sunset tour') =>
  ticket.replace('Sponsored', 'Ad').replace('Blue Finch · 25% off return tickets', byline + ' — ' + claim);

for (const [merchant, claim, paid] of [
  ['Riverside Ltd.', undefined, true],
  ['Sky Travel Co.', undefined, true],
  ['Green Lake Inc.', undefined, true],
  ['Bay Company', 'Book a complimentary visit', false],
  ['Lakeside Library.', undefined, false],
  ['Harbour Trust', undefined, false],
  ['Riverside Ltd.', 'Reserve a free pass', false],
] as const) {
  test('commercial booking boundary for ' + merchant + ' ' + (claim || 'paid'), async () => {
    await visit(listings(reservation(merchant, claim)), async page => {
      const card = page.locator('#ticket');
      if (paid) await expect(card).toBeHidden();
      else {
        await expect(card).toBeVisible();
        await card.getByRole('button').last().click();
        await expect(page.locator('output')).toHaveText('Save Evening cruise');
        expect(await page.evaluate(() => [...(window as any).loss])).toEqual([]);
      }
    });
  });
}

for (const width of [420, 980]) {
  test('initial offers protect grid positions and leave no interactive remnants at ' + width, async () => {
    const html = listings(ticket, hire).replace('</style>', 'article :is(button,a){visibility:visible}</style>') +
      `<script>
        window.points = () => [...document.querySelectorAll('article:not([id]) button')].map(b => {
          const r = b.getBoundingClientRect();
          return [r.left, r.top];
        });
        window.first = points();
      </script>`;
    await visit(html, async page => {
      await expect(page.locator('#ticket')).toBeHidden();
      await expect(page.locator('#hire')).toBeHidden();
      expect(await page.evaluate(() => (window as any).points())).toEqual(await page.evaluate(() => (window as any).first));
      await expect(page.getByRole('button', {name: /Evening cruise|Bike hire/})).toHaveCount(0);
      await expect(page.getByRole('link', {name: 'See offer'})).toHaveCount(0);
      for (const name of ['Bird hide', 'Rock pools', 'Towpath']) {
        await page.keyboard.press('Tab');
        await expect(page.locator('button:focus')).toHaveAccessibleName('Directions');
        await page.keyboard.press('Tab');
        await expect(page.locator('button:focus')).toHaveAccessibleName('Save ' + name);
        await page.keyboard.press('Enter');
        await expect(page.locator('output')).toHaveText('Save ' + name);
      }
    }, width);
  });

  test('a new label on a painted grid keeps the next listing stationary at ' + width, async () => {
    await visit(listings(ticket.replace('Sponsored', 'Local guide')), async page => {
      await page.setViewportSize({ width, height: 880 });
      const card = page.locator('#ticket');
      const next = page.getByRole('heading', { name: 'Rock pools' });
      const point = () => next.evaluate(el => {
        const r = el.getBoundingClientRect();
        return [r.left, r.top];
      });
      await expect(card).toBeVisible();
      await page.waitForTimeout(300);
      const before = await point();
      await card.locator('small').evaluate(el => el.textContent = 'Sponsored');
      await expect(card).toBeHidden({ timeout: 4000 });
      await page.waitForTimeout(350);
      expect(await point()).toEqual(before);
      await page.getByRole('button', { name: 'Save Rock pools' }).click();
      await expect(page.locator('output')).toHaveText('Save Rock pools');
    });
  });
}

test('correction bar clears short ordinary buttons between its corners and centre', async () => {
  const html = listings(ticket).replace('</style>', `
    section {display:block;max-width:480px}
    article {padding:8px;margin-bottom:7px}
    article:not([id]) button {width:57px;height:32px;padding:0}
  </style>`);
  await visit(html, async page => {
    const id = await tabIdForPage(app.sw, page);
    const panel = await app.context.newPage();
    try {
      await panel.goto('chrome-extension://' + new URL(app.sw.url()).host + '/popup.html?tab=' + id);
      await panel.locator('#reveal').press('Enter');
      await page.bringToFront();
      const tag = page.locator('winnow-overlay .tag:visible');
      await expect(tag.getByRole('button', {name: /Not an ad/})).toBeFocused();
      await expect.poll(() => tag.evaluate(bar => {
        const a = bar.getBoundingClientRect();
        return [...document.querySelectorAll('article:not([id]) button')].filter(b => {
          const r = b.getBoundingClientRect();
          return r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top;
        }).map(b => b.textContent);
      })).toEqual([]);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(page.locator('#ticket')).toBeHidden();
      await page.getByRole('button', {name: 'Save Bird hide'}).click();
      await expect(page.locator('output')).toHaveText('Save Bird hide');
    } finally { await panel.close(); }
  });
});

test('keyboard correction of one text offer survives a narrower list in reverse order', async () => {
  const second = reservation('Ferry Services Inc.').replaceAll('Evening cruise', 'Lake ferry').replace('id="ticket"', 'id="boat"');
  await visit(listings(ticket, second), async page => {
    const id = await tabIdForPage(app.sw, page);
    const panel = await app.context.newPage();
    const focus = page.locator('winnow-overlay button:focus-visible');
    let saved: string;
    let dismissed: string;
    try {
      await panel.goto('chrome-extension://' + new URL(app.sw.url()).host + '/popup.html?tab=' + id);
      await expect(panel.locator('#reveal')).toHaveText('Show hidden items (2)');
      await expect(panel.locator('#run')).toBeFocused();
      await panel.keyboard.press('Tab');
      await expect(panel.locator('#reveal')).toBeFocused();
      await panel.keyboard.press('Enter');
      await page.bringToFront();
      await expect(focus).toHaveText('Not an ad');
      await expect(focus).toHaveAccessibleName(/Lake ferry|Evening cruise/);
      const boatFirst = (await focus.getAttribute('aria-label'))!.includes('Lake ferry');
      [dismissed, saved] = boatFirst ? ['#boat', '#ticket'] : ['#ticket', '#boat'];
      await page.keyboard.press('Tab');
      await expect(focus).toHaveText('Hide again');
      await page.keyboard.press('Enter');
      await expect(page.locator(dismissed)).toBeHidden();
      await expect(focus).toHaveText('Not an ad');
      await expect(focus).toHaveAccessibleName(boatFirst ? /Evening cruise/ : /Lake ferry/);
      for (const undo of [true,false]) {
        await page.keyboard.press('Enter');
        await expect(focus).toHaveText('Undo');
        if (undo) {
          await page.keyboard.press('Enter');
          await expect(focus).toHaveText('Not an ad');
        }
      }
      await panel.bringToFront();
      await expect(panel.locator('#reveal')).toBeFocused();
      await panel.keyboard.press('Enter');
      await page.bringToFront();
      await expect(page.locator(saved)).toBeVisible();
      await expect(page.locator(dismissed)).toBeHidden();
    } finally { await panel.close(); }
    await page.setViewportSize({width:415,height:860});
    await page.route('**/reverse', route => route.fulfill({contentType:'text/html',body:listings(second,ticket)}));
    await page.goto('https://outings.test/reverse');
    await waitForQuiet(app.sw, id, {quietMs:850,timeoutMs:12000});
    await expect(page.locator(dismissed)).toBeHidden();
    await expect(page.locator(saved)).toBeVisible();
    const action = saved === '#boat' ? 'Save Lake ferry' : 'Save Evening cruise';
    await page.getByRole('button', {name:action}).click();
    await expect(page.locator('output')).toHaveText(action);
  });
});
