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
// The same utility class appears in two unrelated regions. Only compare a
// badge beside checkout with the corresponding part of the other cards.
for (const mode of ['paid', 'formats', 'two', 'moved', 'appeal', 'all']) test('checkout labels — ' + mode, async () => {
  const page = await app.context.newPage();
  try {
    const url = 'http://range.test/shop';
    const cards = Array.from({length:12},(_,i) => {
      const target = i % 3 === 1;
      const label = (s:string) => '<div><p><span><span class="tiny">' + s + '</span></span></p></div>';
      const word = target || mode === 'all' ? 'Sponsored' :
        mode === 'two' ? 'Poster' : ['Poster','Print','Leaflet','Magazine'][i%4]!;
      const show = mode === 'all' || target || ['formats','two','moved'].includes(mode);
      const badge = !show ? '' : mode === 'moved' && !target ? '<section>' + label(word) + '</section>' : label(word);
      const kind = ['Rose','Lavender','Jasmine','Basil','Sage'][i%5]!;
      return `<li><div><div>
        <div class="product"><a href="/goods/${i}"><img width="176" height="125" src="${picture}"><h3>Market garden number ${i+1}</h3></a>
          <div>${label(kind)}</div><p>£${14+i}.99</p></div>
        <div class="order"><div><button>Add to bag</button>${badge}</div></div>
      </div></div></li>`;
    }).join('');
    const body = `<!doctype html><style>ul{display:grid;grid-template-columns:repeat(4,240px);gap:8px}li{list-style:none}
      .order>div{display:flex;align-items:center;gap:8px}.tiny{font:11px Arial}p,h3{margin:5px 0}</style>
      <h2>${mode==='appeal'?'Sponsor a tree':'Print collection'}</h2><ul>${cards}</ul>
      <script>new MutationObserver(rs=>{for(const r of rs)r.target.closest('li')?.setAttribute('data-taken','1')})
      .observe(document.querySelector('ul'),{subtree:true,attributes:true,attributeFilter:['data-winnow','data-winnow-group']})</script>`;
    await page.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html',body}):r.abort());
    await page.goto(url);
    await scrollThrough(page,100);
    await waitForQuiet(app.sw,await tabIdFor(app.sw,url),{quietMs:900,timeoutMs:20000});
    const state=await page.locator('li').evaluateAll(els=>els.map(e=>!e.checkVisibility({visibilityProperty:true})?'gone':
      e.hasAttribute('data-taken')||[...e.querySelectorAll('img,button,a,span')].some(x=>!x.checkVisibility({visibilityProperty:true}))?'changed':'kept'));
    expect(state).toEqual(Array.from({length:12},(_,i)=>mode==='paid'&&i%3===1?'gone':'kept'));
  } finally {await page.close()}
});
