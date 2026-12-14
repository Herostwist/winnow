// Inspect Chromium's exposed accessibility tree. This does not simulate speech.
import { expect, test, type CDPSession } from '@playwright/test';
import { open, pick, reset10, setup10, sleep, ui, type App } from './ui10-helpers.ts';

const pages: Record<string,string> = {};
let app: App, port: number, close: () => Promise<void>;
test.beforeAll(async () => { ({app,port,close} = await setup10('manual', pages)); });
test.beforeEach(() => reset10(app));
test.afterAll(async () => close?.());

const fixture = (guard: boolean) => `<!doctype html><style>
  body{overflow:hidden;font:17px/1.5 system-ui;margin:0}
  main{max-width:520px;margin:40px auto}button,input{font:inherit}
  #veil{position:fixed;inset:0;background:#1646;z-index:20}
  #sheet{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);
         padding:24px;background:white;z-index:21;width:min(410px,75vw)}
</style><main>
<h1>Check departures</h1><section>
<label>Voucher <input id="code" value="GIFT"></label><button id="task">Redeem voucher</button>
<p id="answer">Total €30</p><p role="status" id="availability">Checking inventory</p></section>
${'<p>The ferry leaves the pier every two hours.</p>'.repeat(28)}</main>
<div id="veil"></div><aside id="sheet" role="dialog" aria-label="Summer events">
<h2>Summer events</h2><p>Sign up for our monthly newsletter.</p><button id="later">Later</button></aside>
<script>
  let active=true;
  later.onclick=()=>{active=false;sheet.remove();veil.remove();document.body.style.overflow=''};
  task.onclick=()=>{
    setTimeout(()=>availability.textContent='Updated',200);
    if(!active||!${guard})answer.textContent='Total €21'
  }
</script>`;

async function notices(cdp: CDPSession) {
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const byId = new Map(nodes.map(node => [node.nodeId,node]));
  const list = [];
  for (const node of nodes) {
    if (node.ignored || node.role?.value !== 'button' || !['Undo','Show it again'].includes(node.name?.value)) continue;
    let parent = byId.get(node.parentId ?? '');
    while (parent && parent.role?.value !== 'status') parent = byId.get(parent.parentId ?? '');
    const props = Object.fromEntries((parent?.properties ?? []).map(p => [p.name,p.value.value]));
    list.push({name:node.name?.value, live:props.live, atomic:props.atomic, exposed:parent?.ignored === false});
  }
  return list;
}

for (const narrow of [false,true]) test('one polite recovery notice, cleared on restore — '+(narrow?'compact':'wide'), async () => {
  pages['/trip'] = fixture(false);
  const {page,tabId,cdp} = await open(app,'http://hall.test:'+port+'/trip',narrow?340:1060,740);
  const check = (name?: string) => expect.poll(()=>notices(cdp)).toEqual(name?[{name,live:'polite',atomic:true,exposed:true}]:[]);
  try {
    await cdp.send('Accessibility.enable');
    await pick(app,tabId);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await ui(cdp)).toast).toContain('Hidden.');
    await check('Undo');
    for(let i=0;i<3;i++){
      await page.reload();
      await expect.poll(async()=>(await ui(cdp)).toast).toContain('Undo');
      await check('Undo');
    }
    for(const blocked of [false,true]){
      pages['/trip']=fixture(blocked);
      await page.reload();
      await expect(page.locator('#sheet')).toBeHidden();
      await sleep(2400);
      await check();
      const task = page.locator('#task');
      await task.press('Enter');
      await sleep(2450);
      await expect(task).toBeFocused();
      await check(blocked?'Show it again':undefined);
      if (blocked) {
        await expect(page.locator('#answer')).toHaveText('Total €30');
        await page.keyboard.press('Tab');
        await expect(page.getByRole('button',{name:'Show it again'})).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.locator('#later')).toBeFocused();
        await check();
        await page.keyboard.press('Enter');
        await task.press('Enter');
      }
      await expect(page.locator('#answer')).toHaveText('Total €21');
      await check();
    }
  } finally {await page.close()}
});
