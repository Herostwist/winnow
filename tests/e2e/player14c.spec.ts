// A reader opens an activity in an existing recording. Use native inputs in
// both documents and assert the effect of each action outside the player.
import { test, expect } from '@playwright/test';
import { getState, hideRules, open, pick, reset10, setup10, ui, type App } from './ui10-helpers.ts';

let app: App, port: number, close: () => Promise<void>;
const tasks = {
  advance: '<p>Find the missing number in this sequence.</p><button>Next</button>',
  return: '<p>Three challenges remain.</p><button>Resume</button>',
  begin: '<p>Arrange the cards in pairs.</p><button>Play</button>',
  explicit: '<p>Arrange the cards in pairs.</p><button>Play</button>',
  delayed: '<activity-panel></activity-panel>',
  choice: '<activity-panel></activity-panel>',
};
const media = {
  title: '<button>Play: Spring tides</button>',
  multiplier: '<button>Playback speed: 1.5×</button>',
  language: '<button>Subtitles: Italian</button>',
  summary: '<button>Skip recap</button>',
  seekTime: '<input type=range aria-label="Seek to 2 minutes 15 seconds">',
  transport: '<button>Next</button><button>Play</button><input type=range aria-label="Volume">',
  unrelated: '<button>Play: Spring tides</button>',
};
const cases={...tasks,...media};
type CaseName=keyof typeof cases;
const child=`<!doctype html><title>Activity</title><main><h3>Recordings</h3><button>Play recording</button></main>
  <output></output>
  <script>
  const root=document.querySelector('main'), result=document.querySelector('output');
  customElements.define('activity-panel', class extends HTMLElement {
    connectedCallback(){
      const privatePanel=this.attachShadow({mode:'closed'});
      privatePanel.innerHTML='<label>Answer <input></label><button>Continue</button>';
      privatePanel.querySelector('button').onclick=e=>{
        if(e.isTrusted)result.textContent+=privatePanel.querySelector('input').value;
      };
    }
  });
  const cases=${JSON.stringify(cases)};
  addEventListener('message',e=>{
    if(e.source!==parent || !Object.hasOwn(cases,e.data))return;
    setTimeout(()=>{
      root.innerHTML=cases[e.data];
      root.setAttribute('data-ready','yes');
      const button=root.querySelector('button');
      if(button)button.onclick=e=>{if(e.isTrusted)result.textContent+='Advanced'};
    },e.data==='delayed'?5100:400);
  });
  </script>`;

function pageFor(kind: CaseName) {
  const launch=kind==='choice'?
    '<label>Activity <select id="go" size="2"><option selected>Recording</option><option>Practice</option></select></label>':
    kind==='explicit'?'<button id="go" aria-controls="widget">Round two</button>':'<button id="go">Start activity</button>';
  return `<!doctype html><title>Number club</title>
    <style>aside{position:fixed;right:16px;bottom:16px;width:320px;background:#254c60}
    iframe{display:block;border:none}#closePlayer{position:absolute;right:2px;top:2px}</style>
    <main><h1>Number club</h1><p>Play the recording or try another round.</p>
    <button id="save">Bookmark chapter</button><button id="openNav" aria-controls="menu">Open menu</button>
    <div id="menu" hidden>All chapters</div>${launch}</main>
    <aside id="dock"><iframe id="widget" title="Number club" height="180" width="320"
    src="http://video.test:{{PORT}}/chapter"></iframe><button id="closePlayer" aria-label="Close">×</button></aside>
    <script>
      const request=()=>widget.contentWindow.postMessage('${kind}','*');
      save.onclick=e=>{if(e.isTrusted)save.textContent='Bookmarked'};
      openNav.onclick=e=>{if(e.isTrusted)menu.hidden=false};
      go.${kind==='choice'?'onchange':'onclick'}=e=>{if(e.isTrusted)request()};
      ${kind in media && kind!=='transport'?'setTimeout(request,1700)':''}
    </script>`;
}

test.beforeAll(async () => {
  const pages:Record<string,string>={'/chapter':child};
  for (const kind of Object.keys(cases) as CaseName[]) pages['/'+kind]=pageFor(kind);
  ({app,port,close}=await setup10('manual',pages));
});
test.afterAll(async()=>close?.());
test.beforeEach(async()=>reset10(app));

async function saved(kind: CaseName) {
  const url='http://numbers.test:'+port+'/';
  const tab=await open(app,url+'advance',1120,770);
  const {page,tabId,cdp}=tab;
  expect((await pick(app,tabId)).ok).toBe(true);
  await page.mouse.move(940,665);
  await expect.poll(async ()=>(await ui(cdp)).picker?.label).toContain('Floating player');
  await page.mouse.click(940,665);
  await expect(page.locator('#dock')).toBeHidden();
  await expect.poll(()=>hideRules(app)).toMatchObject([{player:true}]);
  await page.goto(url+kind);
  await expect(page.locator('#dock')).toHaveAttribute('data-winnow','hide');
  await expect(page.frameLocator('#widget').locator('h3')).toHaveText('Recordings');
  return tab;
}

for(const kind of Object.keys(tasks) as (keyof typeof tasks)[]) test('requested activity — '+kind,async()=>{
  const {page,tabId}=await saved(kind);
  try{
    const control=page.locator('#go');
    await control.focus();
    if(kind==='choice') {
      await expect(control).toHaveValue('Recording');
      await page.keyboard.press('ArrowDown');
      await expect(control).toHaveValue('Practice');
    } else await page.keyboard.press('Enter');
    const frame=page.frameLocator('#widget');
    await expect(frame.locator('main')).toHaveAttribute('data-ready','yes');
    await expect(page.locator('#dock')).toBeVisible({timeout:4000});
    await page.keyboard.press('Tab');
    const privatePanel=kind==='choice'||kind==='delayed';
    if(privatePanel) {
      await page.keyboard.type('Five');
      await page.keyboard.press('Tab');
    }
    await page.keyboard.press('Enter');
    await expect(frame.locator('output')).toHaveText(privatePanel?'Five':'Advanced');
    expect((await getState(app,tabId)).judged).toBe(0);
  }finally{await page.close();}
});

for(const kind of Object.keys(media) as (keyof typeof media)[]) test('preserve player hide — '+kind,async()=>{
  const {page}=await saved(kind);
  try {
    if(kind==='unrelated'){
      await page.locator('#openNav').click();
      await expect(page.locator('#menu')).toBeVisible();
    } else if(kind==='transport') await page.locator('#go').click();
    else {
      await page.locator('#save').click();
      await expect(page.locator('#save')).toHaveText('Bookmarked');
    }
    await expect(page.frameLocator('#widget').locator('main')).toHaveAttribute('data-ready','yes');
    await page.waitForTimeout(1100);
    await expect(page.locator('#dock')).toBeHidden();
  }finally{await page.close();}
});
