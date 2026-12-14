// Titles can sit beside the picture link. Optional metadata can be
// explained above sort controls or outside the list's layout wrapper.
import { expect, test, type BrowserContext, type Worker } from '@playwright/test';
import { configure, launchWithExtension } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
test.beforeAll(async () => {
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { mode: 'auto', backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => { await app?.close(); });

const stock = '<div><label><input type="checkbox"> In stock</label></div>';
const sort = '<nav><label>Sort <select><option>Newest</option><option>Title</option></select></label></nav>';
const description = '<p>We sell reproductions of vintage advertisements and posters.</p>';
const picture = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="122"><rect width="220" height="122" fill="#548"/></svg>');

type Layout = {
  intro?: string; wrapper?: string; title?: 'separate' | 'bold' | 'plain';
  paid?: 'Advertisement' | 'Sponsored';
};
const cases: Record<string, Layout> = {
  section: { intro: description, wrapper: 'section' },
  div: { intro: description, wrapper: 'div' },
  sort: { intro: description + sort },
  stock: { intro: description + stock },
  split: { title: 'separate' },
  byline: { title: 'bold' },
  caption: { title: 'plain' },
  combined: { intro: '<div>' + description + stock + '</div>' + sort, wrapper: 'section', title: 'separate' },
  'ordinary shop': { intro: '<p>Favourite gifts for winter.</p>' + stock, wrapper: 'div', paid: 'Advertisement' },
  'explicit sponsorship': { intro: description + sort, wrapper: 'section', paid: 'Sponsored' },
  'different collection': { intro: description + '<article>End of the previous collection</article>' + stock,
    wrapper: 'section', paid: 'Advertisement' },
  'paid with bold name': { title: 'bold', paid: 'Sponsored' },
  'paid with separate heading': { title: 'separate', paid: 'Sponsored' },
};

for (const [name, { intro, wrapper, title, paid }] of Object.entries(cases)) {
  test('catalogue context — ' + name, async () => {
    const items = Array.from({ length: 12 }, (_, i) => {
      const caption = 'Lake District ' + i;
      const heading = '<h3>' + caption + '</h3>';
      const byline = title === 'bold' ? '<div style="font-weight:bold">' + caption + '</div>' : heading;
      const link = '<a href="/work/' + i + '"><img width="220" height="122" src="' + picture + '" alt="' + caption + '">';
      const product = title === 'separate' ? link + '</a>' + heading : title === 'plain' ?
        link + '</a><div>' + caption + '</div>' : link + byline + '</a>';
      const format = i % 3 === 1 ? '<small>' + (paid ?? 'Advertisement') + '</small>' :
        intro ? '' : paid ? '<small><span>New</span></small>' : '<small>Poster <time>1952</time></small>';
      return '<article data-item="' + i + '">' + product + format + '<strong>£' + (12 + i) +
        '</strong><p>Free delivery</p><button>Add to basket</button></article>';
    }).join('');
    const list = '<main>' + items + '</main>';
    const html = `<!doctype html><html lang=en><meta charset=utf-8><style>
      body{font:16px/1.4 Georgia;margin:15px auto;width:850px}
      main{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
      article{border:1px solid #ccc;padding:10px}img{display:block}
      small{font:12px Arial;display:block;margin-bottom:4px}
      h3,p{margin:5px 0}button{font:16px system-ui}</style>
      <script>new MutationObserver(records=>{for(const rec of records)
        rec.target.closest('[data-item]')?.setAttribute('data-changed','yes')
      }).observe(document,{subtree:true,attributeFilter:['data-winnow','data-winnow-group']})
      document.addEventListener('click',event=>{if(event.isTrusted&&event.target.matches('button'))
        document.querySelector('output').value=event.target.closest('article').dataset.item})</script>
      <h1>Shop the collection</h1>${intro ?? ''}<output></output>
      ${wrapper ? '<' + wrapper + '>' + list + '</' + wrapper + '>' : list}`;
    const page = await app.context.newPage();
    try {
      await page.setViewportSize({ width: 1150, height: 800 });
      await page.route('**/*', route => route.fulfill({ body: html, contentType: 'text/html' }));
      await page.goto('http://print-shop.test/collection');
      await page.waitForTimeout(1650);
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(500);
      const cards = page.locator('[data-item]');
      const states = await cards.evaluateAll(list => list.map(card => {
        const visible = (e: Element) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
        if (!visible(card)) return 'gone';
        return card.hasAttribute('data-changed') || [...card.querySelectorAll('*')].some(e => !visible(e)) ? 'changed' : 'kept';
      }));
      expect(states).toEqual(Array.from({ length: 12 }, (_, i) => paid && i % 3 === 1 ? 'gone' : 'kept'));
      await expect(page.getByRole('button', { name: 'Add to basket' })).toHaveCount(paid ? 8 : 12);
      for (const i of paid ? [0, 2] : [1, 4, 7, 10]) {
        await cards.nth(i).locator('button').click({ timeout: 3000 });
        await expect(page.locator('output')).toHaveText(String(i));
      }
    } finally { await page.close(); }
  });
}
