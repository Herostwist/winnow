// Replay a real keyboard pick, then change page geometry without focusing a new control.
import { test, expect } from '@playwright/test';
import { open, pick, reset10, setup10, type App } from './ui10-helpers.ts';

let app: App, port: number, close: () => Promise<void>;
const fixture = (list: boolean) => `<!doctype html><title>Departures</title>
<style>
body{margin:0;font:16px/25px system-ui}main{padding:75px 18px;min-height:1800px}
header,footer{position:fixed;inset-inline:0;display:flex;justify-content:space-between;padding:15px;background:#c3d6e5}
header{top:0}footer{bottom:0}button{font:inherit;padding:8px}
p{margin:0;padding:8px;border-bottom:1px solid}output{position:fixed;top:90px;right:10px;background:white}
#download{position:fixed;bottom:125px;left:18px}
#offer{position:fixed;inset:10% 8% auto;background:white;padding:24px;z-index:20}
body{overflow:hidden}</style><main><header><button>Previous</button><button>Next</button></header>
<h1>Departures</h1>${list?'':'<a id=download href="/file">Download timetable</a>'}
${Array.from({length:30},(_,i)=>'<p>'+(list?'<a href="#time">Boat '+(i+1)+' · 8.00</a>':'Boat '+i)+'</p>').join('')}
<footer><button id=hold>Hold sailing</button><button>Help</button></footer><output></output></main>
<aside id=offer role=dialog aria-modal=true><h2>Get weekly offers</h2><button id=leave>Maybe later</button></aside>
<script>leave.onclick=()=>{offer.remove();document.body.style.overflow='auto'};
hold.onclick=()=>setTimeout(()=>{document.querySelector("output").textContent="Reserved"},230)</script>`;

test.beforeAll(async () => {
  ({app,port,close} = await setup10('manual', {'/list':fixture(true), '/reply':fixture(false)}));
});
test.beforeEach(async () => reset10(app));
test.afterAll(async () => close?.());

for (const mode of ['list','reply','rtl','long','inline','ancestor','paragraph','gap']) test('notice leaves site actions and late results free — '+mode, async () => {
  const {page,tabId} = await open(app,'http://coast.test:'+port+'/'+(mode==='list'||mode==='rtl'?'list':'reply'),320,['list','rtl','long'].includes(mode)?635:555);
  try {
    if (mode==='rtl') {
      await page.evaluate(()=>document.documentElement.dir='rtl');
      await page.emulateMedia({forcedColors:'active',reducedMotion:'reduce'});
    }
    if (mode === 'gap') {
      // Leave a clear band between two fixed controls at a non-standard height.
      await page.addStyleTag({content: `
        header button {height:128px;width:48%}
        #download {left:12px;right:12px;top:300px;bottom:auto;height:144px}
      `});
    }
    expect((await pick(app,tabId)).ok).toBe(true);
    const heading = await page.getByText('Get weekly offers').boundingBox();
    await page.mouse.move(heading!.x+10,heading!.y+10);
    await page.waitForTimeout(180);
    await page.keyboard.press('Enter');
    const notice = page.locator('[data-winnow-toast] [role=status]');
    const undo = notice.getByRole('button',{name:'Undo'});
    await expect(undo).toBeFocused();
    await expect(notice).toContainText('Hidden');
    const overlap = () => notice.evaluate(el=>{
      const n=el.getBoundingClientRect();
      const hits = [...document.querySelectorAll('main button,a,output,#receipt')].filter(x=>[...x.getClientRects()].some(r=>
        r.width && r.height && n.left < r.right && n.top < r.bottom && n.right > r.left && n.bottom > r.top));
      return [n.left>=0 && n.top>=0 && n.right<=innerWidth && n.bottom<=innerHeight,...hits.map(x=>x.textContent)];
    });
    await expect.poll(overlap,{timeout:1500}).toEqual([true]);
    await page.evaluate(()=>window.scrollTo(0,375));
    await expect.poll(overlap,{timeout:1500}).toEqual([true]);
    const hold=page.locator('#hold');
    await hold.focus();
    if (mode!=='list' && mode!=='rtl') {
      if (mode==='long') {
        // Place many earlier controls out of view. Don't let a scan limit
        // cause a late inline confirmation to be overlooked.
        await page.evaluate(()=>{
          const links=document.createElement('section');
          links.hidden=true;
          links.innerHTML='<a href="#old">Past trip</a>'.repeat(250);
          document.querySelector('output')!.before(links);
          document.querySelector('output')!.style.fontSize='11px';
        });
      }
      // Place the empty receipt inside the occupied rectangle. On confirmation
      // it gains width, without resizing the viewport or transferring focus.
      const box = (await notice.boundingBox())!;
      await page.locator('output').evaluate((el,y)=>{ el.style.top=y+'px'; },box.y+(mode==='long' ? box.height/2 : 10));
    }
    if (['inline','ancestor','paragraph'].includes(mode)) {
      await page.evaluate(mode=>{
        const output = document.querySelector('output')!;
        const parent = document.createElement('div');
        output.replaceWith(parent);
        const receipt = mode==='paragraph' ? document.createElement('p') : output;
        receipt.id='receipt';
        receipt.style.cssText='position:fixed;padding:0;border:none;right:10px;top:'+output.style.top;
        if(mode!=='paragraph') receipt.textContent='Reserved';
        parent.append(receipt);
        if(mode==='inline') receipt.style.display='none';
        if(mode==='ancestor') {
          const style=document.createElement('style');
          style.textContent='.waiting{display:none}';
          document.head.append(style);
          parent.className='waiting';
        }
        document.getElementById('hold')!.onclick=()=>setTimeout(()=>{
          if(mode==='ancestor') parent.className='';
          else if(mode==='inline') receipt.style.display='block';
          else receipt.textContent='Reserved';
        },230);
      },mode);
      await page.waitForTimeout(150);
    }
    await page.keyboard.press('Enter');
    await expect(page.locator('output,#receipt')).toHaveText('Reserved');
    await expect(page.locator('output,#receipt')).toBeVisible();
    await expect.poll(overlap,{timeout:1500}).toEqual([true]);
    await expect(hold).toBeFocused();
    await undo.click();
    await expect(page.locator('#offer')).toBeVisible();
  } finally { await page.close(); }
});
