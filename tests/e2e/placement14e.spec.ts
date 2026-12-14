// The badge alone cannot distinguish payment to the shop for prominence
// from payment towards a customer's purchase.
import { test, expect, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { configure, launchWithExtension } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
test.beforeAll(async () => {
  app = await launchWithExtension({ headless: true, mapAll: true, offline: true });
  await configure(app.sw, { mode: 'auto', backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => { await app?.close(); });

const paid = 'Merchants pay to promote products labelled “Sponsored”.';
const gift = 'Local donors pay for products labelled “Sponsored”.';
const art = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="112" height="48"><rect width="112" height="48" fill="#164"/></svg>');
const grid = ['Pine', 'Yew', 'Maple', 'Birch', 'Oak', 'Ash'].map((wood,i) =>
  `<article id="c${i}"><small>${i % 3 === 1 ? 'Sponsored' : 'Available'}</small>
  <a href="/swatch/${i}"><img width=112 height=48 src="${art}"><strong>${wood}</strong></a>
  <p>£${i+3} each</p><button aria-label="Add ${wood}">Add</button></article>`).join('');
const documentFor = (key: string) => `<!doctype html><meta charset=utf-8><style>
body{width:740px;margin:auto;font:16px/1.25 system-ui}section{display:grid;grid-template-columns:repeat(3,1fr)}
a,small,img{display:block}article{padding:5px;border:1px solid}p{margin:6px}</style>
<main><h2>Furniture samples</h2><p id="terms">${key}</p>
<div><input type=search aria-label="Filter"><button id="sort">Reverse order</button></div>
<output>6 items</output><section id="samples">${grid}</section></main>
<script>
sort.onclick=()=>samples.replaceChildren(...Array.from(samples.children).reverse())
samples.onclick=e=>{if(e.isTrusted&&e.target.matches("button"))document.title=e.target.ariaLabel}
</script>`;

async function check(html: string, run: (p: Page) => Promise<void>) {
  const page = await app.context.newPage();
  try {
    await page.route('**/*', route => route.request().resourceType() === 'document' ?
      route.fulfill({ contentType: 'text/html', body: html }) : route.abort());
    await page.addInitScript(() => {
      const marks = new Set();
      (window as any).seen = marks;
      new MutationObserver(ms => {
        for (const m of ms) if (m.target instanceof Element && m.target.closest('article') &&
          (m.oldValue || m.target.hasAttribute('data-winnow'))) marks.add(m.target.closest('article')!.id);
      }).observe(document, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ['data-winnow'] });
    });
    await page.goto('https://timber.test/list');
    await page.waitForTimeout(1400);
    await run(page);
  } finally { await page.close(); }
}

for (const [name, html] of Object.entries({
  donor: documentFor(gift),
  negation: documentFor(paid.replace('pay','do not pay')),
  exception: documentFor(paid + ' Except this collection.'),
  separate: documentFor(paid).replace('<div>', '<h3>Donated samples</h3><div>'),
  unrelated: documentFor(paid).replace('6 items','This section shows sponsorship status'),
  obscured: documentFor(paid).replace('id="terms"', 'id="terms" style="opacity:0"'),
  alternate: documentFor(paid).replaceAll('Available', 'Unclaimed'),
  wrongAction: documentFor(paid).replaceAll('aria-label="Add ', 'aria-label="Sponsor '),
  secondary: documentFor(paid).replaceAll('</article>', '<button>Request a brochure</button></article>'),
  content: documentFor(paid).replaceAll('</article>', ' Delivery suspended until spring.</article>'),
})) test('compact shop keeps ' + name, async () => {
  await check(html, async page => {
    await expect(page.locator('article:visible')).toHaveCount(6);
    expect(await page.evaluate(() => [...(window as any).seen])).toEqual([]);
  });
});

for (const key of [paid, 'Sellers pay us to feature the listings marked Sponsored. Prices include VAT.']) {
  test('compact shop honours and then withdraws ' + key, async () => {
    await check(documentFor(key), async page => {
      const products = page.locator('article:visible strong');
      await expect(products).toHaveText(['Pine','Maple','Birch','Ash']);
      await page.locator('#sort').click();
      await page.waitForTimeout(850);
      await expect(products).toHaveText(['Ash','Birch','Maple','Pine']);
      await page.getByRole('button',{name:'Add Birch'}).click();
      await expect(page).toHaveTitle('Add Birch');
      await page.locator('#terms').evaluate((el, text) => el.textContent = text, gift);
      await expect(products).toHaveCount(6);
      await page.getByRole('button',{name:'Add Oak'}).click();
      await expect(page).toHaveTitle('Add Oak');
    });
  });
}
