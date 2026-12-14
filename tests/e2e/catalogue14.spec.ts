// A product grid can be introduced outside its layout container. The
// payment key tests use the same mixed badges with and without that key.
import { expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { configure, launchWithExtension } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
test.beforeAll(async () => {
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { mode: 'auto', backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => { await app?.close(); });

const image = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="122"><rect width="220" height="122" fill="#245"/></svg>');
const targeted = (i: number) => i % 3 === 1;
const prices = [12, 17, 20, 19, 11, 15, 8, 16, 7, 16, 10, 18];

function products(badges?: string[], brand = true): string {
  const items = prices.map((price, i) => {
    const name = 'Tern Collection ' + i;
    const paid = brand ? 'Tern | Sponsored' : 'Sponsored';
    const label = badges ? '<small>' + (targeted(i) ? paid : badges[i % badges.length]) + '</small>' : '';
    const format = !badges && targeted(i) ? '<small>Advertisement</small>' : '';
    return `<article data-index="${i}"><a href="/item/${i}">${label}<img src="${image}" width="220" height="122"
      alt="${name}"><h3>${name}</h3></a>${format}<strong>£${price}</strong>
      <p>Free delivery</p><button>Add to basket</button></article>`;
  }).join('');
  return '<main>' + items + '</main>';
}

async function open(html: string, verify: (page: Page) => Promise<void>) {
  const page = await app.context.newPage();
  try {
    await page.setViewportSize({ width: 1150, height: 800 });
    const body = `<!doctype html><html lang="en"><meta charset="utf-8">
      <style>body{font:16px/1.4 Georgia;margin:15px auto;width:850px}
      main{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
      main article{border:1px solid #ccc;padding:10px}
      small{font:12px Arial;display:block;margin-bottom:4px}
      img,shop-results{display:block}h3,p{margin:5px 0}button{font:16px system-ui}</style>
      <script>new MutationObserver(rs=>{for(const r of rs)
        r.target.closest('[data-index]')?.setAttribute('data-changed','yes')
      }).observe(document,{subtree:true,attributeFilter:['data-winnow','data-winnow-group']})
      document.addEventListener('click',e=>{if(e.isTrusted&&e.target.matches('main button'))
        document.querySelector('output').value=e.target.closest('article').dataset.index})</script>
      <h1>Collection store</h1>${html}`;
    await page.route('**/*', r => r.fulfill({ body, contentType: 'text/html' }));
    await page.goto('http://retail.test/shop');
    await page.waitForTimeout(1750);
    await verify(page);
  } finally { await page.close(); }
}

async function checkProducts(page: Page, paid = false, index = 0, hiddenPrice = false) {
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(500);
  const grid = page.locator('main').nth(index);
  const items = grid.locator('article');
  const actual = await items.evaluateAll((cards, allowHiddenPrice) => cards.map(card => {
    const visible = (n: Element) => n.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    if (!visible(card)) return 'gone';
    if (card.hasAttribute('data-changed') || [...card.querySelectorAll('*')].some(n => !visible(n) &&
        !(allowHiddenPrice && n.matches('strong')))) return 'changed';
    return 'kept';
  }), hiddenPrice);
  expect(actual).toEqual(prices.map((_, i) => paid && targeted(i) ? 'gone' : 'kept'));
  await expect(grid.getByRole('button', { name: 'Add to basket' })).toHaveCount(paid ? 8 : 12);
  for (const index of paid ? [0, 2] : [1, 4, 7, 10]) {
    await items.nth(index).getByRole('button', { name: 'Add to basket' }).click({ timeout: 4000 });
    await expect(page.locator('output')).toHaveText(String(index));
  }
}

const intro = '<p>We sell reproductions of historical advertisements and posters.</p>';
for (const [kind, layout] of Object.entries({
  controls: intro + '<nav><button>Refine selection</button></nav><form role="search"><input type="search"></form>',
  count: intro + '<div>12 designs</div>',
  artwork: '<div><img src="' + image + '" alt="Sample">' + intro + '</div>',
  pictures: intro + '<nav aria-label="More collections"><a href="/cats"><img src="' + image + '" alt="Cats"></a></nav>',
  categories: intro + '<nav role="list"><a role="listitem" href="/mountains">Mountains</a></nav>',
  legend: '<p>Archive categories include Photograph, Map, Advertisement and Poster.</p>',
  medium: '<p>The caption gives each work’s original medium when known.</p>',
  separator: intro + '<hr>',
  wrappers: intro + '<article><shop-results>',
})) {
  test('print collection context — ' + kind, async () => {
    const end = kind === 'wrappers' ? '</shop-results></article>' : '';
    await open(layout + '<output></output>' + products() + end, page => checkProducts(page));
  });
}

for (const [name, before, attributes, after, paid = false] of [
  ['accessible list name', '', 'aria-label="Reproductions of vintage advertising"', ''],
  ['referenced legend', '', 'aria-describedby="terms"',
    '<p id="terms">The captions identify the original medium of each design.</p>'],
  ['split introduction', '<h2>Historical prints</h2><p>Advertising from the railways.</p>', '', ''],
  ['gallery navigation with menu', intro + '<nav><a href="/gallery"><img src="' + image +
    '" alt="Browse art"></a><button aria-expanded="false">More categories</button></nav>', '', ''],
  ['commercial list', '<h2>Historical prints</h2><p>Products marked Advertisement are paid placements.</p>', '', '', true],
  ['unrelated description', '', 'aria-describedby="terms"',
    '<p id="terms">Products marked Advertisement are paid placements.</p><p>Historical advertisements</p>', true],
] as const) {
  test('optional format field — ' + name, async () => {
    const grid = products().replace('<main>', '<main ' + attributes + '>');
    await open(before + '<output></output>' + grid + after, page => checkProducts(page, paid));
  });
}

test('the basket and dynamic result count agree after a keyboard price filter', async () => {
  const form = `<button aria-controls="budget" onclick="budget.hidden=!budget.hidden">Filter</button>
    <div id="budget" hidden><label><input type="checkbox"> Under £15</label></div>
    <div id="count">12 designs</div><output></output>
    <script>document.querySelector("input").onchange=e=>{
      let total=0;
      for(const card of document.querySelectorAll("main article")){
        card.hidden=e.target.checked&&Number(card.querySelector("strong").textContent.slice(1))>=15;
        if(!card.hidden)total++;
      }
      count.textContent=total+' designs';
    }</script>`;
  await open(intro + form + products(), async page => {
    const basket = page.getByRole('button', { name: 'Add to basket' });
    await expect(basket).toHaveCount(12);
    for (const key of ['Tab', 'Enter', 'Tab', 'Space']) await page.keyboard.press(key);
    await page.waitForTimeout(1500);
    await expect(page.locator('#count')).toHaveText('5 designs');
    await expect(basket).toHaveCount(5);
    await expect(page.locator('main article:visible h3')).toHaveText(
      prices.flatMap((price, i) => price < 15 ? ['Tern Collection ' + i] : []));
    await page.keyboard.press('Space');
    await page.waitForTimeout(1500);
    await expect(page.locator('#count')).toHaveText('12 designs');
    await checkProducts(page);
  });
});

const key = '<p>Paid placements are labelled Sponsored.</p>';
const heading = '<h2>Shop our cups</h2>';
const mixed = ['New', 'Sale'];
test('a payment declaration applies only to the grid it introduces', async () => {
  await open(heading + key + '<output></output>' + products(mixed) +
    '<h2>Other works</h2><p>The labels here describe the original format.</p>' + products(mixed), async page => {
    await checkProducts(page, true);
    await checkProducts(page, false, 1);
  });
});

const examples: Record<string, { intro: string; paid?: boolean; badges?: string[]; plain?: boolean }> = {
  declared: { intro: heading + key, paid: true },
  collection: { intro: '<h2>Our ceramics</h2>' + key, paid: true },
  emphasis: { intro: '<h3>Winter favourites</h3>' + key.replace('Sponsored', '<em>Sponsored</em>'), paid: true },
  reversed: { intro: '<h2>For the table</h2><p>Products labelled “Sponsored” are paid placements.</p>', paid: true },
  sorted: { intro: heading + key + '<nav><label>Sort: <select><option>Price</option></select></label></nav>', paid: true },
  hiddenEmphasis: { intro: heading + key.replace('Sponsored', '<b style="opacity:0">Sponsored</b>') },
  qualifiedSort: { intro: heading + key + '<div>Labels below are historical. <select><option>A–Z</option></select></div>' },
  donation: { intro: '<h2>Community fundraiser</h2><p>Sponsored means a donor covers shipping.</p>' },
  donorContext: { intro: '<h2>Donor funded gifts</h2>' + key },
  plain: { intro: heading + '<p>Paid listings are marked Sponsored.</p>', plain: true, paid: true },
  missing: { intro: heading },
  negated: { intro: heading + '<p>Paid placements are not labelled Sponsored.</p>' },
  quoted: { intro: heading + '<p>Examples only. Paid placements are labelled Sponsored.</p>' },
  hidden: { intro: heading + key.replace('<p>', '<p hidden>') },
  clipped: { intro: heading + key.replace('<p>', '<p style="clip-path:inset(100%)">') },
  qualifier: { intro: heading + 'That rule does not apply here. ' + key },
  explanation: { intro: heading + '<p>The labels give the original format.</p>' + key },
  conflicting: { intro: heading + key + '<p>Here Sponsored is a status, not a placement.</p>' },
  separate: { intro: heading + key + '<section><h3>End of collection</h3></section><h2>Other products</h2>' },
  fields: { intro: heading + key, badges: ['Poster', 'Leaflet'] },
  appeal: { intro: '<h2>Sponsor a rescue animal</h2>' + key },
};
for (const [name, example] of Object.entries(examples)) {
  test('mixed product badges — ' + name, async () => {
    await open(example.intro + '<output></output>' + products(example.badges ?? mixed, !example.plain),
      page => checkProducts(page, example.paid));
  });
}

test('a price in hidden markup does not establish the purchase', async () => {
  const grid = products(mixed).replaceAll('<strong>', '<strong style="opacity:0">');
  await open(heading + key + '<output></output>' + grid, async page => {
    await checkProducts(page, false, 0, true);
    await expect(page.locator('main article strong')).toHaveCount(12);
    expect(await page.locator('main article strong').evaluateAll(prices =>
      prices.every(p => !p.checkVisibility({ opacityProperty: true })))).toBe(true);
  });
});

test('a declared payment and a reordered visible checkout support an actual disclosure', async () => {
  const grid = products(mixed).replaceAll(/(<strong>.*?<\/strong>)\s*<p>Free delivery<\/p>/g,
    '<p>Standard shipping</p><div>$1</div>');
  await open(heading + '<p>Paid results are marked “Sponsored”.</p><output></output>' + grid, async page => {
    await expect(page.locator('main article p + div > strong')).toHaveCount(12);
    await checkProducts(page, true);
  });
});

test('rating and regional delivery are still product details under a payment declaration', async () => {
  const grid = products(mixed).replaceAll('<p>Free delivery</p>', '<span>4.5 out of 5 stars</span><p>Free US shipping</p>');
  await open('<h2>Everyday tableware</h2>' + key + '<output></output>' + grid, page => checkProducts(page, true));
});

for (const widget of [
  '<span role="switch" aria-label="Show gift options" tabindex="0"></span>',
  '<span onclick="this.textContent=1" aria-label="Delivery help"></span>',
  '<help-menu></help-menu>',
]) {
  test('payment copy cannot take a separate task — ' + widget.slice(0, 14), async () => {
    const grid = products(mixed).replaceAll('</article>', widget + '</article>');
    const component = widget.includes('help-menu') ? `<script>document.querySelectorAll('help-menu').forEach(
      menu=>menu.attachShadow({mode:'open'}).innerHTML='<button>Ask for help</button>')</script>` : '';
    await open(heading + key + '<output></output>' + grid + component, page => checkProducts(page));
  });
}
