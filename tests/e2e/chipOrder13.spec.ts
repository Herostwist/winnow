// A chip can move above or below an item to avoid a page control.
// Its ordinal must keep identifying the same card in document order.
import { test, expect, type Page } from '@playwright/test';
import { getState, msg, open, reset10, setup10, type App } from './ui10-helpers.ts';

let app: App, port: number, close: () => Promise<void>;
const paper = `<!doctype html><title>Shore birds</title><style>
  body{font:16px/1.4 Georgia;margin:10px;width:calc(100% - 20px);max-width:950px}
  small{font:12px Arial;color:#505251;display:block}h1{font-size:25px}
  main{display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:8px}
  .slot{border:1px solid #938c82;padding:2px}img{display:block;max-width:100%}
  button{min-height:30px;font-size:16px}
  </style><h1>Channel Review</h1><button>Start reading</button>
  <main>${['Winter bikes','Harbour breaks','Snow shoes'].map((alt,i) => `<div class="slot"><small>Advertisement</small>
    <a href="http://bikes.test/offer-${i}"><img src="/img" width="247" height="95" alt="${alt}"></a></div>`).join('')}</main>
  <button>Next story</button><p>Harbour volunteers protect migrating birds this week.
  Read about new viewing areas and winter weather advice.</p>`;
test.beforeAll(async () => {
  let next = 0;
  const named = paper.replaceAll('class="slot"', () => `class="slot" id="unit${++next}"`);
  ({app,port,close} = await setup10('auto',{'/birds':paper,'/named':named}));
  await app.context.route('**/img', route => route.fulfill({contentType:'image/svg+xml',
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="247" height="95"><rect width="247" height="95" fill="#57b"/></svg>'}));
});
test.beforeEach(async () => reset10(app));
test.afterAll(async () => close?.());

async function chips(page: Page) {
  return page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('main .slot'));
    const reviewed = cards.filter(card => card.matches('[data-winnow=reveal]') || card.querySelector('[data-winnow=reveal]'));
    return [...document.querySelectorAll('winnow-overlay')].flatMap(host =>
      [...host.shadowRoot!.querySelectorAll('.box.revealed')].map(box => {
        const outline = box.getBoundingClientRect();
        const card = reviewed.find(item => {
          const r = item.getBoundingClientRect();
          return Math.abs(r.left-outline.left)<2 && Math.abs(r.top-outline.top)<2;
        });
        const ordinal = reviewed.indexOf(card!)+1;
        return {
          alt:card?.querySelector('img')?.alt,
          focused:box.querySelector('button') === host.shadowRoot!.activeElement,
          number:`${ordinal} of ${reviewed.length}`,
          labels:[...box.querySelectorAll('button')].map(b => b.getAttribute('aria-label')),
        };
      }));
  });
}
async function check(page: Page, n: number) {
  await expect(page.locator('winnow-overlay .box.revealed')).toHaveCount(n);
  await expect.poll(async () => {
    const state = await chips(page);
    return state.every(x=>x.alt && x.labels.length===2 && x.labels.every(label=>label?.includes(x.number)));
  }).toBe(true);
}

for(const width of [800,1080,320]) test('ordinals identify the corrected card through Undo and reload at '+width, async () => {
  const {page,tabId}=await open(app,`http://birds.test:${port}/birds`,width,666);
  try {
    await expect.poll(async ()=>(await getState(app,tabId)).hidden).toBe(3);
    await msg(app,tabId,{type:'reveal',on:true});
    const focused=page.locator('winnow-overlay .tag button:focus');
    await expect(focused).toHaveText('Not an ad');
    await check(page,3);
    const target=(await chips(page)).find(c=>c.focused)!;
    await page.keyboard.press('Enter');
    const undo=page.locator('[data-winnow-toast] button');
    await expect(undo).toBeFocused();
    await check(page,2);
    await page.keyboard.press('Enter');
    await expect(focused).toHaveText('Not an ad');
    await check(page,3);
    expect((await chips(page)).find(c=>c.focused)?.alt).toBe(target.alt);
    await page.keyboard.press('Enter');
    await expect(undo).toBeFocused();
    await msg(app,tabId,{type:'reveal',on:false});
    await expect(page.locator('main img:visible')).toHaveCount(1);
    await page.reload();
    await expect(page.locator('main img:visible')).toHaveCount(1);
    await expect(page.locator('main img:visible')).toHaveAttribute('alt',target.alt!);
  } finally { await page.close(); }
});

for (const path of ['named', 'birds']) {
  test('a correction survives grid reflow and a reload — ' + path, async () => {
    const { page, tabId } = await open(app, `http://grid.test:${port}/${path}`, 650, 666);
    try {
      await expect.poll(async () => (await getState(app, tabId)).hidden).toBe(3);
      await msg(app, tabId, {type:'reveal', on:true});
      await expect(page.locator('winnow-overlay .tag button:focus')).toHaveText('Not an ad');
      const target = (await chips(page)).find(c => c.focused)!;
      await page.keyboard.press('Enter');
      await expect(page.locator('[data-winnow-toast] button')).toBeFocused();
      await msg(app, tabId, {type:'reveal', on:false});
      const visible = page.locator('main img:visible');
      await expect(visible).toHaveCount(1);
      await expect(visible).toHaveAttribute('alt', target.alt!);
      for (const width of [650, 1080]) {
        await page.setViewportSize({width, height:666});
        await page.reload();
        await expect.poll(async () => (await getState(app, tabId)).hidden, {timeout:4000}).toBe(2);
        await expect(visible).toHaveCount(1);
        await expect(visible).toHaveAttribute('alt', target.alt!);
      }
    } finally { await page.close(); }
  });
}

// A story action can appear only after sign-in. Its presence changes the
// safe boundary for the image but leaves the same image in the same slot.
for (const before of [false, true]) test('a correction survives a neighbouring control being ' + (before ? 'removed' : 'added'), async () => {
  const url = `http://quay.test:${port}/named`;
  let action = before;
  const route = async (r: import('@playwright/test').Route) => {
    let n = 0;
    const body = paper.replace('display:grid;', 'width:620px;')
      .replaceAll('width="247" height="95"', 'width="600" height="140"')
      .replaceAll('class="slot"', () => `class="slot" id="unit${++n}"`)
      .replaceAll('</a></div>', (action ? '</a><button>Save story</button>' : '</a>')+'</div>');
    await r.fulfill({contentType:'text/html', body});
  };
  await app.context.route(url, route);
  const {page, tabId} = await open(app,url,1080,700);
  try {
    await expect.poll(async () => (await getState(app,tabId)).hidden).toBe(3);
    await msg(app, tabId, {type:'reveal', on:true});
    await expect(page.locator('winnow-overlay .tag button:focus')).toHaveText('Not an ad');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-winnow-toast] button')).toBeFocused();
    await msg(app, tabId, {type:'reveal', on:false});
    const visible = page.locator('main img:visible');
    await expect(visible).toHaveCount(1);
    const image = await visible.getAttribute('alt');
    await page.addInitScript(alt => {
      new MutationObserver(records => {
        for (const r of records) {
          const el = r.target as Element;
          const photo = el.matches('img') ? el : el.querySelector('img');
          if (photo?.getAttribute('alt') === alt && [r.oldValue, el.getAttribute(r.attributeName!)].some(v => v === 'hide' || v === 'hold'))
            document.documentElement.dataset.correctedImageLost = 'yes';
        }
      }).observe(document, {subtree:true, attributeOldValue:true, attributeFilter:['data-winnow','data-winnow-group']});
    }, image);
    for (const next of [!before, before]) {
      action = next;
      await page.reload();
      await expect.poll(async () => (await getState(app,tabId)).hidden, {timeout:4000}).toBe(2);
      await expect(visible).toHaveCount(1);
      await expect(visible).toHaveAttribute('alt',image!);
      expect(await page.locator('html').getAttribute('data-corrected-image-lost')).toBeNull();
      await expect(page.locator('main button:visible')).toHaveCount(action ? 3 : 0);
    }
  } finally {
    await app.context.unroute(url,route);
    await page.close();
  }
});
