// Priced catalogue fields, rescue statuses and paid products can have the
// same card shape. Exercise Automatic with the built-in classifier.
import { expect, test } from '@playwright/test';
import { configure, launchWithExtension, scrollThrough, tabIdFor, waitForQuiet } from '../harness.mjs';
import type { App } from './interim7c-helpers.ts';

let app: App;
test.beforeAll(async () => {
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { mode: 'auto', backend: { kind: 'builtin', hybrid: false } });
});
test.afterAll(async () => app?.close());

const picture = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="122"><rect width="100%" height="100%" fill="teal"/></svg>');
const intro = '<h2>Sponsor a rescue animal</h2><p>Each gift helps our sanctuary care for its residents.</p>';
const options = '<label>Order by <select><option>Name</option><option>Monthly cost</option></select></label>';
const actions = '<button>Name</button><button>Monthly cost</button>';
const filters = {
  heading: '<section><h3>Filter results</h3>' + options + '</section>',
  buttons: '<section>Order by ' + actions + '</section>',
  toolbar: '<nav role="toolbar"><h3>Choose a view</h3>' + actions + '</nav>',
  select: '<section>' + options + '</section>',
};

type Layout = keyof typeof filters | 'two' | 'classes' | 'nested' | 'creator' | 'paid' | 'linked' | 'after-list';
const layouts: Layout[] = ['two', 'classes', 'nested', 'creator', 'heading', 'buttons', 'toolbar', 'select', 'paid', 'linked', 'after-list'];

for (const layout of layouts) test('catalogue and profile actions — ' + layout, async () => {
  const charity = layout in filters;
  const store = ['paid', 'linked', 'after-list'].includes(layout);
  let before = '<h2>Reproduction prints</h2><p>Each label gives the original format of the item.</p>';
  if (charity) before = intro + filters[layout as keyof typeof filters];
  if (store) before = '<h2>Everyday ceramics</h2>';
  if (layout === 'after-list') before = intro + '<section><h3>Our residents</h3><article>Animal profiles</article>' + actions + '</section>';
  const items = Array.from({ length: 12 }, (_, i) => {
    const special = i % 3 === 1;
    const title = (charity ? 'Resident ' : store ? 'Quay clay cup ' : 'Seaside print ') + i;
    const format = layout === 'two' ? 'Poster' : ['Leaflet', 'Poster', 'Brochure', 'Ticket'][i % 4];
    // A control-only toolbar above a status list must not rely on the
    // alternative badge for protection. Some profiles have no badge.
    const other = charity ? (layout === 'buttons' || layout === 'toolbar' ? '' : 'Available') : store ? 'New' : format;
    const value = special ? (layout === 'linked' ? 'Quay | Sponsored' :
      charity || store || layout === 'creator' ? 'Sponsored' : 'Advertisement') : other;
    const style = ['classes', 'nested', 'creator'].includes(layout) ? ` class="colour-${special ? 'gold' : i % 4} badge"` : '';
    const marker = value ? `<small${style}>${value}</small>` : '';
    const tag = layout === 'nested' ? `<div class="meta-${i}">${marker}</div>` : marker;
    return `<article id="item${i}">${layout === 'linked' ? '' : tag}<a href="/detail/${i}">
      ${layout === 'linked' ? tag : ''}<img src="${picture}" alt="${title}"><h3>${title}</h3></a>
      <strong>£${10 + i}</strong><p>${charity ? 'per month' : 'Free delivery'}</p>
      <button>${charity ? 'Meet ' + title : 'Add to basket'}</button></article>`;
  }).join('');
  const body = `<!doctype html><html lang="en"><meta charset="utf-8"><style>
    body { font:16px/1.4 Georgia; margin:15px auto; width:850px }
    main { display:grid; grid-template-columns:repeat(3,1fr); gap:10px }
    article { border:1px solid #aaa; padding:10px }
    img,small { display:block } small { font:12px Arial } h3,p { margin:5px 0 }
  </style>${before}<output></output><main>${items}</main>
  <script>
    document.querySelector('main').addEventListener('click', event => {
      if (event.isTrusted && event.target.matches('button')) document.querySelector('output').value = event.target.closest('article').id;
    });
    new MutationObserver(changes => {
      for (const change of changes) {
        const item = change.target.closest('article');
        if (item) item.dataset.marked = 'yes';
      }
    }).observe(document.querySelector('main'), {subtree:true, attributes:true, attributeFilter:['data-winnow', 'data-winnow-group']});
  </script>`;
  const page = await app.context.newPage();
  try {
    await page.setViewportSize({ width: 1150, height: 800 });
    const url = 'http://collection.test/' + layout;
    await page.route('**/*', route => route.request().url() === url ?
      route.fulfill({ contentType: 'text/html', body }) : route.abort());
    await page.goto(url);
    await scrollThrough(page, 100);
    await waitForQuiet(app.sw, await tabIdFor(app.sw, url), { quietMs: 900, timeoutMs: 20000 });
    const cards = page.locator('main article');
    await expect(cards).toHaveCount(12);
    const actual = await cards.evaluateAll(els => els.map(el => !el.checkVisibility() ? 'gone' :
      el.hasAttribute('data-marked') || [...el.querySelectorAll('button, a, img, h3, small')].some(x => !x.checkVisibility()) ? 'changed' : 'kept'));
    expect(actual).toEqual(Array.from({ length: 12 }, (_, i) => store && i % 3 === 1 ? 'gone' : 'kept'));
    for (const index of store ? [0] : [1, 0]) {
      await cards.nth(index).locator('button').click({ timeout: 2000 });
      await expect(page.locator('output')).toHaveText('item' + index);
    }
  } finally { await page.close(); }
});
