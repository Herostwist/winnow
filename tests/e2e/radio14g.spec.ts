// A museum tour can be reopened without loading a second document or
// changing the transport controls. Use a local one-second silent PCM loop.
import { expect, test, type Page } from '@playwright/test';
import { getState, hideRules, open, pick, reset10, setup10, ui, type App } from './ui10-helpers.ts';

let app: App, port: number, close: () => Promise<void>;
const wav = Buffer.alloc(44 + 8000, 128);
wav.write('RIFF', 0);
wav.writeUInt32LE(wav.length - 8, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24);
wav.writeUInt32LE(8000, 28);
wav.writeUInt16LE(1, 32);
wav.writeUInt16LE(8, 34);
wav.write('data', 36);
wav.writeUInt32LE(wav.length - 44, 40);

const tour = `<!doctype html><title>Gallery guide</title>
  <main><h3>Landscape</h3>
    <audio loop muted src="data:audio/wav;base64,${wav.toString('base64')}"></audio>
    <div role="toolbar"><button id="start">Play audio</button>
      <button id="rate">1.25x</button><button id="pin">Add bookmark</button></div>
    <output></output>
  </main>
  <script>
    const sound=document.querySelector('audio'), result=document.querySelector('output');
    start.onclick=e=>{if(e.isTrusted) sound.play()};
    sound.ontimeupdate=()=>{
      if(!sound.paused && sound.currentTime>0 && !result.textContent) result.textContent='Playing';
    };
    rate.onclick=e=>{if(e.isTrusted) sound.playbackRate=1.25};
    pin.onclick=e=>{
      if(e.isTrusted && !sound.paused && sound.playbackRate===1.25) result.textContent+=' · Position saved';
    };
    addEventListener('message',e=>{
      if(e.source!==parent) return;
      const group=document.querySelector('[role=toolbar]');
      if(e.data==='advance') {
        document.querySelector('h3').textContent='Portrait';
        rate.textContent='1,25×';
        pin.textContent='Bookmark';
      }
      if(e.data==='article') group.outerHTML='<article><audio></audio><button>Play</button><button id="save">Bookmark</button></article>';
      if(e.data==='form') group.insertAdjacentHTML('beforeend','<form><audio></audio><button>Play</button><button id="save">Bookmark</button></form>');
      if(e.data==='long') pin.textContent='Bookmark exhibition guide';
      if(e.data==='question') rate.textContent='1.25× magnification question';
      if(e.data==='removed') sound.remove();
      if(e.data==='field') group.insertAdjacentHTML('beforeend','<label>Feedback <input></label>');
      if(e.data!=='advance') document.querySelector('main').onclick=event=>{
        if(event.isTrusted && event.target.matches('button')) {
          event.preventDefault();
          result.textContent+='Confirmed';
        }
      };
    });
  </script>`;

const gallery = `<!doctype html><title>Gallery</title>
  <style>section{position:fixed;bottom:12px;right:12px;width:306px;background:white}
    iframe{display:block;border:none}</style>
  <main><h1>Gallery map</h1>
    <button id="other" aria-controls="plan">Show audio player</button><span id="plan" hidden>Equipment map</span>
    <button id="launch">Show audio player</button>
    <button id="linked" aria-controls="guide" aria-expanded="false">Launch the media player</button>
    <button id="info">View artist biography</button><output id="bio"></output>
  </main>
  <section id="panel"><button id="quit">Dismiss</button>
    <iframe id="guide" width="306" height="176" title="Museum guide" src="http://audio.test:{{PORT}}/tour"></iframe>
  </section>
  <script>
    other.onclick=e=>{if(e.isTrusted) plan.hidden=false};
    launch.onclick=linked.onclick=e=>{if(e.isTrusted) {panel.hidden=false;bio.textContent+='Opened'}};
    quit.onclick=e=>{if(e.isTrusted) {panel.hidden=true;bio.textContent+='Dismissed'}};
    info.onclick=e=>{if(e.isTrusted) bio.textContent+=' · Painter and teacher'};
    new MutationObserver(records=>{
      if(records.some(r=>r.oldValue==='hide') && panel.getAttribute('data-winnow')!=='hide') document.body.dataset.released='yes';
    }).observe(panel,{attributes:true,attributeFilter:['data-winnow'],attributeOldValue:true});
  </script>`;

test.beforeAll(async () => {
  ({ app, port, close } = await setup10('manual', { '/gallery': gallery, '/tour': tour }));
});
test.afterAll(async () => close?.());
test.beforeEach(async () => reset10(app));

async function update(page: Page, action: string) {
  await page.locator('#guide').evaluate((el, action) => {
    (el as HTMLIFrameElement).contentWindow!.postMessage(action, '*');
  }, action);
}

async function chosen(check: (page: Page) => Promise<void>) {
  const { page, tabId, cdp } = await open(app, 'http://museum.test:' + port + '/gallery', 1040, 760);
  try {
    const panel = page.locator('#panel');
    const box = (await page.locator('#guide').boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    expect((await pick(app, tabId)).ok).toBe(true);
    await page.mouse.move(x, y);
    await expect.poll(async () => (await ui(cdp)).picker?.label).toContain('Floating player');
    await page.mouse.click(x, y);
    await expect(panel).toBeHidden();
    await expect.poll(() => hideRules(app)).toMatchObject([{ player: true }]);
    await update(page, 'advance');
    await expect(page.frameLocator('#guide').locator('h3')).toHaveText('Portrait');
    await page.waitForTimeout(1200);
    await expect(panel).toBeHidden();
    await expect(page.locator('body')).not.toHaveAttribute('data-released', 'yes');
    await check(page);
    expect(await hideRules(app)).toMatchObject([{ player: true }]);
    expect(await getState(app, tabId)).toMatchObject({ scanned: false, hidden: 0 });
  } finally { await page.close(); }
}

for (const width of [384, 1160]) {
  test('saved tour stays hidden through an update, then opens unchanged at ' + width, () => chosen(async page => {
    await page.setViewportSize({ width, height: 760 });
    await page.reload();
    const panel = page.locator('#panel'), child = page.frameLocator('#guide');
    await expect(panel).toHaveAttribute('data-winnow', 'hide');
    await page.locator('#launch').evaluate(el => (el as HTMLButtonElement).click());
    await page.locator('#other').click();
    await expect(page.locator('#plan')).toBeVisible();
    await update(page, 'advance');
    await expect(child.locator('h3')).toHaveText('Portrait');
    await page.waitForTimeout(1200);
    await expect(panel).toBeHidden();
    await expect(page.locator('body')).not.toHaveAttribute('data-released', 'yes');
    if (width === 384) {
      await page.keyboard.press('Tab');
      await expect(page.locator('#launch')).toBeFocused();
      await page.keyboard.press('Enter');
    } else await page.locator('#linked').click();
    await expect(panel).toBeVisible();
    await child.locator('#start').click();
    await expect(child.locator('output')).toHaveText('Playing');
    await child.locator('#rate').click();
    await child.locator('#pin').click();
    await expect(child.locator('output')).toHaveText('Playing · Position saved');
    await page.locator('#info').click();
    await expect(page.locator('#bio')).toHaveText('Opened · Painter and teacher');
  }));
}

for (const action of ['article', 'form', 'long', 'question', 'removed', 'field']) {
  test('tour releases a separate task without a launch — ' + action, () => chosen(async page => {
    await update(page, action);
    await expect(page.locator('#panel')).toBeVisible({ timeout: 4000 });
    const child = page.frameLocator('#guide');
    if (action === 'field') {
      await child.getByLabel('Feedback').click();
      await page.keyboard.type('More tours');
      await expect(child.getByLabel('Feedback')).toHaveValue('More tours');
    } else {
      const selector = action === 'article' || action === 'form' ? '#save' : action === 'question' ? '#rate' : '#pin';
      await child.locator(selector).click();
      await expect(child.locator('output')).toHaveText('Confirmed');
    }
  }));
}
