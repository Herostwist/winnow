// Independent destinations are not a single unit just because they share a row.
import { test, expect, type BrowserContext, type Worker } from '@playwright/test';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../harness.mjs';

let app: {context:BrowserContext; sw:Worker; close():Promise<void>};
test.beforeAll(async () => {
  app = await launchWithExtension({headless:true,mapAll:true});
  await configure(app.sw,{mode:'auto',backend:{kind:'builtin',hybrid:false}},'');
});
test.afterAll(async () => app?.close());

const pic = (size: number) => `<img width="${size}" height="104" alt="" src="/image">`;
const label = '<small>Advertisement</small>';
const offer = '<a href="http://outdoors.test/packs">' + pic(180) + '<b>Shop the winter collection of hiking packs</b></a>';
const local = '<a id="service" href="/events">' + pic(180) + '<b>Library events and opening times</b></a>';
const side = (html: string) => '<div class="item">' + html + '</div>';
const pair = (first:string,second:string) => '<div class="pair">' + first + second + '</div>';
const examples: Record<string,string> = {
  named: '<div class="pair ad-slot">' + side(label+offer) + side(local) + '</div>',
  accessible: '<div class="pair" aria-label="Sponsored">' + side(offer) + side(local) + '</div>',
  linkedCaption: pair(offer.replace('>'+pic(180),'>'+label+pic(180)),local),
  split: pair(side(label+offer.replace('<b>','</a><b><a href="http://outdoors.test/packs">').replace('</b></a>','</a></b>')),side(local)),
  smallLinked: pair(label+offer.replace(pic(180),pic(118)),local),
  smallText: pair(label+offer.replace(pic(180),pic(118)),local.replace(pic(180),'')),
  smallCard: pair(side(label+offer.replace(pic(180),pic(118))),side(local)),
  stacked: '<div class="pair" style="display:grid;grid-template-columns:1fr 1fr">'
    + label + '<a style="grid-column:1" href="http://outdoors.test/packs">' + pic(320) + '</a>' + local + '</div>',
  ribbon: pair('<div>'+label+'</div>'+offer,local),
  controls: pair('<div>'+label+'</div>'+offer,local.replace(pic(180),'')),
  wrapped: pair(label + '<div><div>'+offer+'</div></div>',side(local)),
  two: pair(side(label + offer), side(local)),
  linked: pair(side(offer.replace('>'+pic(180), '>'+label+pic(180))),side(local)),
  reverse: pair(side(local),side(label+offer)),
  flat: pair(label + offer,local),
  grouped: pair(side('<header>'+label+'</header>'+offer),side(local)),
  before: pair(label + side(offer),side(local)),
  text: pair(side(label+offer),side(local.replace(pic(180),''))),
};
const companion = pair(side(local.replace('id="service"', '')),side(local.replace('id="service"', '')));
for (const variant of ['two','linked','before','smallCard','linkedCaption','grouped','reverse','named','flat','text','accessible']) {
  examples['feed-'+variant] = '<div class="feed">' + examples[variant] + companion.repeat(6) + '</div>';
}
for (const [name,content] of Object.entries(examples)) {
  test('separate publisher destination remains available — '+name, async () => {
    const page = await app.context.newPage();
    try {
      const url = 'http://books.test/'+name;
      const body = `<!doctype html><style>
        body{font:18px/1.4 system-ui;margin:24px}small{display:block;font:11px/18px Arial}
        .pair{display:flex;width:850px;gap:12px;margin-bottom:24px}
        .item{flex:1}a{display:flex;align-items:center;gap:12px}
        </style><main><h1>What's on</h1>${content}
        <section id="positive">${label}<a href="http://merchant.test/offer">${pic(600)}</a></section>
        </main><script>
        const target = document.querySelector('#service');
        window.lost = [];
        new MutationObserver(records=>{
          for (const m of records) if (m.target.contains(target) &&
            [m.oldValue,m.target.getAttribute(m.attributeName)].some(v=>v==='hide'||v==='hold'))
              lost.push(m.target.className||m.target.tagName);
        }).observe(document,{subtree:true,attributes:true,attributeOldValue:true,
          attributeFilter:['data-winnow','data-winnow-group']});
        target.onclick=e=>{e.preventDefault(); if(e.isTrusted) target.dataset.clicked='true'};
        </script>`;
      await page.route('**/*',route => route.request().url()===url ? route.fulfill({contentType:'text/html',body}) :
        route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="112"><rect width="300" height="112" fill="purple"/></svg>'}));
      await page.goto(url);
      await waitForQuiet(app.sw,await tabIdFor(app.sw,url));
      await expect(page.locator('#positive img')).toBeHidden();
      expect(await page.evaluate(() => (window as unknown as {lost:string[]}).lost)).toEqual([]);
      const ad = page.locator('a[href*="outdoors.test"]').first();
      if (name === 'stacked' || name === 'smallCard') await expect(ad).toBeHidden({timeout:1500});
      // Record misses even when the label and link have no common
      // container of their own. A mixed-row hide is never a success.
      if (await ad.isVisible()) console.log('Visible offer:',name);
      const link = page.locator('#service');
      await link.click({timeout:4000});
      await expect(link).toHaveAttribute('data-clicked','true');
    } finally {await page.close();}
  });
}
