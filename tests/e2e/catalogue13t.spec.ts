// An item's format can read "Advertisement". Changing the markup on
// neighbouring products must not remove that item's checkout.
import { expect, test, type BrowserContext, type Worker } from '@playwright/test';
import { configure, launchWithExtension } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
test.beforeAll(async () => {
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { mode: 'auto', backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => { await app?.close(); });

const picture = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="122"><rect width="100%" height="100%" fill="#264"/></svg>');
const formats = {
  date: '<small>Brochure <time datetime="1946">1946</time></small>',
  wrapper: '<small><span>Brochure 1946</span></small>',
  emphasis: '<strong>Brochure 1946</strong>',
  range: '<small>1935–1946</small>',
  contents: '<div style="display:contents"><b>Brochure</b> <time>1946</time></div>',
  star: '<small>Brochure 1946</small>',
  choice: '<small>Brochure 1946</small>',
  before: '<small>Brochure <time>1946</time></small>',
  reordered: '<small>Brochure <time>1946</time></small>',
  optional: '',
  sponsored: '',
  retail: '<small><span>New</span></small>',
  linked: '<small>New</small>',
};

for (const [mode, ordinary] of Object.entries(formats)) {
  test('print format and payment labels — ' + mode, async () => {
    const paid = ['sponsored', 'retail', 'linked'].includes(mode);
    const intro = mode === 'optional' ? '<p>The labels identify the original medium of each work. Some are unknown.</p>' : '';
    const items = Array.from({ length: 12 }, (_, i) => {
      const target = i % 3 === 1;
      const name = 'Sailing collection ' + i;
      const badge = target ? '<small>' + (paid ? 'Sponsored' : 'Advertisement') + '</small>' : ordinary;
      const prefix = !target ? '' : mode === 'star' ? '<span title="Staff pick">★</span>' :
        mode === 'choice' || mode === 'before' ? '<em>Limited</em>' : '';
      const link = '<a href="/item/' + i + '">' + (mode === 'linked' ? badge : '') +
        '<img width="220" height="122" src="' + picture + '" alt="' + name + '"><h3>' + name + '</h3></a>';
      const product = mode === 'linked' ? link : mode === 'before' || (mode === 'reordered' && !target) ? badge + link : link + badge;
      return '<article>' + prefix + product + '<strong>£' + (i + 9) + '</strong><p>Free delivery</p><button>Add to basket</button></article>';
    }).join('');
    const order = mode === 'reordered' ? 'article{display:flex;flex-direction:column}a{order:-1}' : '';
    const html = `<!doctype html><html lang=en><meta charset=utf-8><style>
      body{font:16px/1.4 Georgia;margin:15px auto;width:850px}
      main{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
      article{border:1px solid #ccd1cf;padding:10px}
      small{font:12px Arial;display:block;margin-bottom:4px}img{display:block}
      h3,p{margin:5px 0}button{font:16px system-ui}${order}</style>
      <script>new MutationObserver(records=>{for(const rec of records)
        rec.target.closest('article')?.setAttribute('data-changed','yes')
      }).observe(document,{subtree:true,attributeFilter:['data-winnow','data-winnow-group']})
      document.addEventListener('click',event=>{if(event.isTrusted&&event.target.matches('button'))
        document.querySelector('output').value=event.target.closest('article').querySelector('h3').textContent})</script>
      <h1>Collections</h1>${intro}<output></output><main>${items}</main>`;
    const page = await app.context.newPage();
    try {
      await page.setViewportSize({ width: 1150, height: 800 });
      await page.route('**/*', route => route.fulfill({ body: html, contentType: 'text/html' }));
      await page.goto('http://edition.test/shop');
      await page.waitForTimeout(1600);
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(500);
      const cards = page.locator('article');
      const state = await cards.evaluateAll(list => list.map(card => {
        const visible = (e: Element) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
        if (!visible(card)) return 'gone';
        return card.hasAttribute('data-changed') ||
          [...card.querySelectorAll('a,button,h3,img,small')].some(e => !visible(e)) ? 'changed' : 'kept';
      }));
      expect(state).toEqual(Array.from({ length: 12 }, (_, i) => paid && i % 3 === 1 ? 'gone' : 'kept'));
      await expect(page.getByRole('button', { name: 'Add to basket' })).toHaveCount(paid ? 8 : 12);
      for (const index of paid ? [0, 2] : [1, 4, 7, 10]) {
        await cards.nth(index).locator('button').click({ timeout: 3000 });
        await expect(page.locator('output')).toHaveText('Sailing collection ' + index);
      }
    } finally { await page.close(); }
  });
}
