import { test, expect } from '@playwright/test';
import { setup10, getState, open, type App } from './ui10-helpers.ts';

let app: App;
let port: number;
let close: () => Promise<void>;

// A library has its own catalogue, with recording and archive services
// hosted elsewhere. Its card template is also used for paid promotions.
function catalogue(mode: string) {
  const links = ['Reading rooms', 'Recorded talks', 'Library card', 'Events', 'Digitised maps', 'Opening times', 'Locations', 'Staff'];
  const picture = (name: string) => `<img width="270" height="134" alt="${name}" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='270' height='134'%3E%3Crect fill='navy' width='100%25' height='100%25'/%3E%3C/svg%3E">`;
  return `<!doctype html><html lang="en"><style>
    .row{display:grid;grid-template-columns:repeat(4,280px);gap:8px}
    .row>div{height:165px} img{display:block} .sr{position:absolute;width:1px;height:1px;overflow:hidden}
    </style><h1>Library services</h1><div class="row">` +
    links.map((name,i)=>{
      const external = i===1 || i===4;
      const icon = external || mode==='icons' ? picture(name) : '<b>'+name+'</b>';
      const help = mode==='brief' ? '' : '<span class="sr">New browser window</span>';
      return `<div class="ad tile slide"><a id="link${i}" href="${external?'http://media'+i+'.test':''}/access/${i}">${icon}${external?help:''}</a></div>`;
    }).join('') +
    `</div><section id="offer"><small>Advertisement</small><a href="http://vendor.test/bags">${picture('Sale on book bags')}</a></section>
    <script>
    window.removed=[];
    new MutationObserver(records=>records.forEach(r=>{
      for(const a of document.querySelectorAll('.row a')){
        if(r.target.contains(a)||a.contains(r.target)) removed.push(a.id)
      }
    })).observe(document,{subtree:true,attributeFilter:['data-winnow','data-winnow-group']});
    document.addEventListener('click',e=>{e.preventDefault();if(e.isTrusted) document.title=e.target.closest('a').id});
    </script></html>`;
}

test.beforeAll(async () => {
  ({ app, port, close } = await setup10('auto', {
    '/mixed': catalogue('mixed'), '/brief': catalogue('brief'), '/icons': catalogue('icons')
  }));
});
test.afterAll(async () => { await close(); });

for (const layout of ['mixed','brief','icons']) {
  test('external service tiles remain usable among local links / ' + layout, async () => {
    const { page, tabId } = await open(app, `http://paper.test:${port}/${layout}`);
    try {
      await expect.poll(async () => (await getState(app, tabId)).phase).toBe('done');
      await expect(page.locator('#offer img')).toBeHidden();
      expect(await page.evaluate(() => (window as unknown as {removed:string[]}).removed)).toEqual([]);
      for (const id of ['link1','link4']) {
        await page.locator('#'+id).click({ timeout: 2000 });
        await expect(page).toHaveTitle(id);
      }
    } finally { await page.close(); }
  });
}
