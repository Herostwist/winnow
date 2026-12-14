// A widget can mix local news and promotions without using any img tag.
// Separate news roundups may be served by a different publisher entirely.
import { test, expect } from '@playwright/test';
import { setup10, getState, open, type App } from './ui10-helpers.ts';

let app: App, port: number, close: () => Promise<void>;
const art = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='214' height='109'%3E%3Crect fill='teal' width='100%25' height='100%25'/%3E%3C/svg%3E";
const style = `<!doctype html><style>
body{font:16px/1.3 Arial}.band{width:900px;display:flex;gap:12px;margin:14px 0}
.tile{width:286px;height:205px}small{display:block;text-align:right;height:22px}
.pic,img{display:block;background:#147;width:214px;height:109px}a{display:block}
</style><h1>Seaside Gazette</h1>`;
const monitor = `<script>
window.loss=[];
new MutationObserver(rows=>{for(const row of rows){
 const el=row.target;if(el.closest('.story')||el.querySelector('.story'))loss.push(el.tagName)
}}).observe(document,{attributes:true,subtree:true,attributeFilter:['data-winnow','data-winnow-group']});
document.addEventListener('click',e=>{e.preventDefault();if(e.isTrusted)document.title=e.target.closest('a').getAttribute('href')})
</script>`;
function shelf(thumb: boolean, allPaid: boolean) {
  return style + monitor + Array.from({length:5}, (_, i) =>
    '<div class="band">' + [0,1,2].map(j=>{
      const paid = allPaid || j!==1;
      const url = (paid ? 'https://store'+j+'.test' : '')+'/news/'+i;
      const help = '<a href="https://about.test/info">ⓘ</a>';
      return `<div class="tile ${paid?'offer':'story'}"><small>${paid?'Advertisement':''}</small>
        <a href="${url}">${thumb?'<img src="'+art+'">':'<span class="pic"></span>'}</a>
        <a href="${url}" class="link">${paid?'Walking jacket sale, all colours on offer':'Cup final moved to Sunday after overnight rain'}</a>${paid?help:''}</div>`;
    }).join('') + '</div>').join('');
}
const roundup = style + monitor + '<h2>From our sister publication</h2><div class="band ads panels story">' +
  ['Council announces two new public parks this summer', 'Lifeboat crew looking for volunteers', 'Ferry timetable changes from June', 'Five ways to explore the old quarter'].map((name,i) =>
    `<a class="link" href="https://journal.test/news/${i}"><img alt="${name}" src="${art}">${name}</a>`).join('') + '</div>';

test.beforeAll(async () => {
  ({app, port, close} = await setup10('auto', {
    '/plain': shelf(false,false), '/images': shelf(true,false), '/offers': shelf(false,true), '/roundup': roundup,
  }));
});
test.afterAll(async () => close?.());

for (const design of ['plain','images','offers','roundup']) test('independent story links in a recommendation row / '+design, async () => {
  const { page, tabId } = await open(app, 'http://press.test:'+port+'/'+design,1150,800);
  try {
    await expect.poll(async () => (await getState(app,tabId)).phase).toBe('done');
    await page.waitForTimeout(700);
    const stories = page.locator('.story .link');
    expect(await page.evaluate(() => (window as unknown as {loss:string[]}).loss)).toEqual([]);
    await expect(stories).toHaveCount(design==='roundup'?4:design==='offers'?0:5);
    for (const a of await stories.all()) {
      await a.click({timeout:3000});
      await expect(page).toHaveTitle((await a.getAttribute('href'))!);
    }
    if (design!=='roundup') {
      await expect(page.locator('.offer')).toHaveCount(design==='offers'?15:10);
      await expect(page.locator('.offer :is(a,small,img,.pic):visible')).toHaveCount(0,{timeout:2500});
    }
  } finally { await page.close(); }
});

for (const kind of ['local','named','different destination']) test('separate information stays actionable / '+kind, async () => {
  const documentBody = shelf(true,false)
    .replaceAll('https://about.test/info',kind==='local'?'/info':'https://directory.test/help')
    .replaceAll('>ⓘ</a>',(kind==='named'?' aria-label="Article information"':'')+' data-control>ⓘ</a>')
    .replaceAll(/href="(https:\/\/store\d+\.test\/news\/\d+)" class="link"/g,
      kind==='different destination'?'href="$1?topic=local" class="link"':'$&');
  const url='http://press.test:'+port+'/actions';
  const page=await app.context.newPage();
  try {
    await page.route(url, r=>r.fulfill({contentType:'text/html',body:documentBody}));
    await page.goto(url);
    await page.waitForTimeout(1800);
    await expect(page.locator('[data-control]:visible')).toHaveCount(10);
    const action=page.locator('[data-control]').first();
    await action.click({timeout:3000});
    await expect(page).toHaveTitle((await action.getAttribute('href'))!);
  } finally { await page.close(); }
});
