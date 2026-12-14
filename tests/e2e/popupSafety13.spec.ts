// Review 7e. Same popup on several page designs. The picker and visit paths
// must leave a usable article or restore the site's controls and say why.
import { expect, test } from '@playwright/test';
import { hideRules, msg, open, pick, rect, reset10, setup10, sleep, ui, type App } from './ui10-helpers.ts';

const fixture = (script = '', decorate = '') => `<!doctype html><html>
<style>
  body{margin:0;font:16px/1.4 sans-serif}
  main{margin:auto;width:700px;height:2600px}
  #notice{box-sizing:border-box;width:420px;height:240px;position:fixed;left:50%;top:50%;
    transform:translate(-50%,-50%);z-index:101;padding:20px;background:white;border:1px solid grey}
  #cover{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:100}
  .decor{position:fixed;inset:0;pointer-events:none}
</style>
${decorate}
<main><h1>Travelling the coast</h1>
<a href="#part">Next stop</a> <input aria-label="Search"> <button>Menu</button>
<p>Ferries leave from the old jetty. Arrive early to get a seat.</p>
<div id="chart" style="height:420px;background:#eef">Map</div></main>
<div id="cover"></div>
<div id="notice" style="color:#333; border-radius: 8px"><h2>Weekend letters</h2><button>Dismiss</button></div>
<script>
const article=document.querySelector('main'), box=document.querySelector('#notice'), cover=document.querySelector('#cover');
const body=document.body;
body.style.overflow='hidden';
window.artificial=0;
for (const type of ['keydown','wheel','touchmove']) addEventListener(type,e=>{if(!e.isTrusted)window.artificial++},true);
${script}
</script></html>`;

const pages: Record<string, string> = {};
let app: App, port: number, close: () => Promise<void>;
test.beforeAll(async () => { ({ app, port, close } = await setup10('manual', pages)); });
test.afterAll(async () => close?.());
test.beforeEach(() => reset10(app));

async function choose(html: string) {
  pages['/paper'] = html;
  const view = await open(app, `http://seaside.test:${port}/paper`);
  const { page, tabId } = view;
  await pick(app, tabId);
  const b = (await rect(page, '#notice'))!;
  await page.mouse.move(b.x + 48, b.y + 18, { steps: 3 });
  await sleep(100);
  await page.mouse.click(b.x + 48, b.y + 18);
  return view;
}

const unsafe = {
  'timed snap back': 'setInterval(()=>scrollTo(0,0),220)',
  'SVG dimmer': `cover.remove();body.insertAdjacentHTML('beforeend','<svg style="position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:100"><rect width="100%" height="100%" fill="#0008"/></svg>')`,
  'closed shadow cover': `cover.removeAttribute('id');cover.attachShadow({mode:'closed'}).innerHTML='<div style="position:fixed;inset:0;z-index:100;background:#0007"></div>'`,
  'SVG filter': `body.insertAdjacentHTML('beforeend','<svg width="0" height="0"><filter id="fog"><feGaussianBlur stdDeviation="4"/></filter></svg>');article.style.filter='url(#fog)'`,
  'tab order disabled': `article.setAttribute('aria-hidden','true');for(const e of article.querySelectorAll('a, input, button')) e.tabIndex=-1`,
  'in-flow wall': `cover.remove();article.style.display='none';box.style.cssText='position:static;transform:none;margin:100px auto'`,
};
for (const [name, script] of Object.entries(unsafe)) {
  test(`refuse ${name} on pick and when rebuilt`, async () => {
    const bad = fixture(script);
    const first = await choose(bad);
    if (name === 'timed snap back') expect((await ui(first.cdp)).toast).toContain('Checking');
    await expect.poll(async () => (await ui(first.cdp)).toast).toContain('Not hidden');
    expect(await rect(first.page, '#notice')).toBeTruthy();
    expect(await hideRules(app)).toHaveLength(0);
    await first.page.close();
    const { page, cdp } = await choose(fixture());
    await expect.poll(async () => (await hideRules(app)).length).toBe(1);
    pages['/paper'] = bad;
    await page.reload();
    await expect.poll(async () => (await ui(cdp)).toast).toContain('was not applied');
    expect(await rect(page, '#notice')).toBeTruthy();
    expect(await page.locator('[data-winnow=hide]').count()).toBe(0);
    await page.close();
  });
}

for (const [name, script] of Object.entries({
  Tab: `document.addEventListener('keydown',e=>{if(e.key==='Tab')e.preventDefault()},true)`,
  PageDown: `addEventListener('keydown',e=>{if(e.key==='PageDown')e.preventDefault()},true)`,
  focus: `document.addEventListener('focusin',e=>{if(article.contains(e.target))e.target.blur()},true)`,
  wheel: `addEventListener('wheel',e=>e.preventDefault(),{passive:false})`,
  touch: `document.addEventListener('touchmove', e => {
    e.preventDefault();
    if (e.isTrusted && e.defaultPrevented) body.dataset.blockedSwipe = 'yes';
  }, {passive:false})`,
})) {
  test(`a real blocked ${name} rolls back a pick and a rule`, async () => {
    for (const rebuilt of [false, true]) {
      const { page, cdp } = await choose(fixture(rebuilt ? '' : script));
      await expect.poll(async () => (await hideRules(app)).length).toBe(1);
      if (rebuilt) {
        pages['/paper'] = fixture(script);
        await page.reload();
        await expect.poll(async () => (await ui(cdp)).toast).toContain('Winnow hid');
      }
      await sleep(300);
      expect(await page.evaluate(() => (window as unknown as { artificial: number }).artificial)).toBe(0);
      if (name === 'focus') await page.locator('main input').click();
      else if (name === 'wheel') {
        await page.mouse.move(470, 120);
        await page.mouse.wheel(0, 250);
      } else if (name === 'touch') {
        // A compositor scroll alone does not establish that the document
        // received a cancellable gesture. Verify the site's own listener.
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 420, y: 550 }] });
        for (const y of [500, 400, 300]) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 420, y }] });
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await expect(page.locator('body')).toHaveAttribute('data-blocked-swipe', 'yes');
      } else await page.keyboard.press(name);
      await expect.poll(async () => (await ui(cdp)).toast).toContain(rebuilt ? 'was not applied' : 'Not hidden');
      expect(await rect(page, '#notice')).toBeTruthy();
      expect(await rect(page, '#cover')).toBeTruthy();
      await expect.poll(async () => (await hideRules(app)).length).toBe(rebuilt ? 1 : 0);
      await page.close();
    }
  });
}

test('fixed decorations, map and size observer survive the pick, reveal and repeat visit', async () => {
  const { page, cdp, tabId } = await choose(fixture(`
    window.zoom=0;
    document.getElementById('chart').addEventListener('wheel',e=>{e.preventDefault();window.zoom++},{passive:false});
    setInterval(()=>{if(!box.offsetWidth)document.body.dataset.replaced='true'},90);
    window.taken=false;
    new MutationObserver(records=>{if(records.some(r=>r.target.matches('.decor')))window.taken=true})
      .observe(body,{subtree:true,attributes:true,attributeFilter:['data-winnow']});
  `, `<div class="decor" style="z-index:-1;background:#ABC;pointer-events:auto"></div>
    <div class="decor" style="z-index:10;background:radial-gradient(transparent 60%,#0002)"></div>
    <div class="decor" style="z-index:999;opacity:.06;background-image:linear-gradient(#111,#222)"></div>`));
  for (const visit of [1, 2]) {
    if (visit === 2) await page.reload();
    await expect.poll(async () => (await ui(cdp)).toast).toMatch(visit === 1 ? /Hidden/ : /Winnow hid/);
    await sleep(2150);
    expect(await page.evaluate(() => {
      const w = window as unknown as { artificial: number; zoom: number; taken: boolean };
      return [w.artificial, w.zoom, w.taken, scrollY, document.body.dataset.replaced ?? 'no'];
    })).toEqual([0, 0, false, 0, 'no']);
    expect(await rect(page, '#notice')).toBeNull();
    await page.mouse.move(500, 330);
    await page.mouse.wheel(0, 120);
    await sleep(300);
    expect(await page.evaluate(() => (window as unknown as { zoom: number }).zoom)).toBe(1);
    expect(await rect(page, '#notice')).toBeNull();
    await msg(app, tabId, { type: 'reveal', on: true });
    expect(await rect(page, '#notice')).toBeTruthy();
    expect(await page.locator('#notice').getAttribute('style')).toBe('color:#333; border-radius: 8px');
    await msg(app, tabId, { type: 'reveal', on: false });
    expect(await rect(page, '#notice')).toBeNull();
  }
  await page.close();
});

test('a native snap scroller does not advance during the check', async () => {
  const { page, cdp } = await choose(fixture(`
    article.style.height='auto';
    document.documentElement.style.scrollSnapType='y mandatory';
    for (let n = 1; n <= 4; n++) {
      const part = document.createElement('section');
      part.style.cssText='scroll-snap-align:start;height:100vh';
      part.innerHTML='<p>Stage '+n+' of the journey</p>';
      article.append(part);
    }
    window.initial=scrollY;
  `));
  await expect.poll(async () => (await ui(cdp)).toast).toContain('Hidden.');
  await sleep(2250);
  expect(await page.evaluate(() => scrollY === (window as unknown as {initial:number}).initial)).toBe(true);
  const y = await page.evaluate(() => scrollY);
  await page.keyboard.press('PageDown');
  await expect.poll(async () => page.evaluate(() => scrollY)).toBeGreaterThan(y + 150);
  await page.close();
});

// A usable first link is insufficient. The rest of the article must be reachable.
for (const [name, script] of Object.entries({
  delayedBlur: `document.addEventListener('focusin',e=>{if(story.contains(e.target))setTimeout(()=>e.target.blur(),140)})`,
  cycle: `home.insertAdjacentHTML('afterend','<a href="#tides">Tides</a>');document.addEventListener('focusin',e=>{if(story.contains(e.target))home.focus()})`,
  redirect: `document.addEventListener('focusin',e=>{if(story.contains(e.target))home.focus()})`,
  trap: `article.addEventListener('keydown',e=>{if(e.key==='Tab')e.preventDefault()})`,
  blur: `document.addEventListener('focusin',e=>{if(story.contains(e.target))setTimeout(()=>e.target.blur(),40)})`,
  untabbable: `for(const el of story.querySelectorAll('button,input'))el.tabIndex=-1`,
  disabled: `for(const el of story.querySelectorAll('button,input'))el.disabled=true`,
  blockedClick: `window.buttonAttempts=0;article.addEventListener('click',e=>{
    if (e.target.closest('button')) window.buttonAttempts++;
    e.preventDefault();e.stopImmediatePropagation();
  },true)`,
  latePageDown: `setTimeout(()=>addEventListener('scroll',()=>{if(scrollY)scrollTo(0,0)}),3000)`,
  readingTarget: `const copy=document.createElement('div');copy.tabIndex=-1;copy.innerHTML='<p>News about the harbour</p>'.repeat(40);story.prepend(copy);copy.addEventListener('wheel',e=>e.preventDefault(),{passive:false})`,
  lateScroll: `setTimeout(()=>addEventListener('scroll',()=>{if(scrollY)scrollTo(0,0)}),3000)`,
  blockedCopy: `const copy=document.createElement('div');copy.innerHTML='<p>News about the harbour</p>'.repeat(40);story.prepend(copy);copy.addEventListener('wheel',e=>e.preventDefault(),{passive:false})`,
  flat: `const column=document.createElement('div');column.append(...story.children);story.replaceWith(column);for(const el of column.querySelectorAll('button,input'))el.tabIndex=-1`,
  disabledBesideLink: `story.insertAdjacentHTML('beforeend','<a href="#fares">Fares</a>');for(const el of story.querySelectorAll('button,input'))el.disabled=true`,
  unavailableBooking: `
    const actions=document.createElement('section');
    actions.append(story.querySelector('button'), story.querySelector('input'));
    actions.querySelector('button').textContent='Reserve a seat';
    actions.querySelector('input').placeholder='Enter route';
    story.prepend(actions);
    actions.insertAdjacentHTML('afterend','<a href="#fares">Fares</a>');
    for(const el of actions.children)el.disabled=true;
  `,
  modalKeys: `home.insertAdjacentHTML('afterend','<a id="tides" href="#tides">Tides</a>');article.addEventListener('keydown',e=>{if(e.key==='Tab'&&e.target.id==='tides'){e.preventDefault();home.focus()}})`,
  blockedScroll: `article.addEventListener('wheel',e=>e.preventDefault(),{passive:false})`,
  strongTint: `cover.remove();box.insertAdjacentHTML('beforebegin','<div id="film" class="decor" style="z-index:100;background:rgba(215,126,45,.46)"></div>')`,
  controlledDimmer: `
    cover.remove();
    box.insertAdjacentHTML('beforebegin','<div id="film" class="decor" style="z-index:100;background:rgba(22,22,22,.4)"></div>');
    article.insertAdjacentHTML('afterbegin','<button id="dim" aria-controls="reader film" aria-pressed="true">Dim page for night reading</button>');
    document.querySelector('#dim').onclick=()=>{const f=document.querySelector('#film');f.hidden=!f.hidden;};
  `,
  tint: `cover.remove();box.insertAdjacentHTML('beforebegin','<div id="film" class="decor" style="z-index:100;background:rgba(190,130,50,.2)"></div>')`,
})) {
  test(`preserve access past the first navigation link, ${name}`, async () => {
    const structure = `
      const story = document.createElement('article'), home = article.querySelector('a');
      story.append(...article.querySelectorAll('input,button,p,#chart'));
      article.append(story);
      window.filmTouched=false;
      new MutationObserver(rows=>{if(rows.some(r=>r.target.id==='film'))window.filmTouched=true})
        .observe(body,{attributes:true,subtree:true,attributeFilter:['data-winnow']});
    `;
    for (const rebuilt of [false, true]) {
      const { page, cdp } = await choose(fixture(structure + (rebuilt ? '' : script)));
      if (rebuilt) {
        await expect.poll(async () => (await hideRules(app)).length).toBe(1);
        pages['/paper'] = fixture(structure + script);
        await page.reload();
      }
      await sleep(['lateScroll', 'latePageDown'].includes(name) ? 3600 : 720);
      if (name === 'blockedClick') await page.locator('article button').click();
      else if (name === 'latePageDown') await page.keyboard.press('PageDown');
      else if (['blockedScroll', 'blockedCopy', 'readingTarget', 'lateScroll'].includes(name)) {
        const p = (await rect(page, 'article p'))!;
        await page.mouse.move(p.x + 60, p.y + 10);
        await page.mouse.wheel(0, 250);
      } else if (['redirect', 'trap', 'blur', 'delayedBlur', 'cycle', 'modalKeys'].includes(name)) {
        for (let i = 0; i < 6 && !await rect(page, '#notice'); i++) {
          await page.keyboard.press('Tab');
          await sleep(name === 'delayedBlur' ? 260 : 120);
        }
      }
      if (name === 'blockedClick') {
        // A reversal after a real action must explain the risk of repeating it.
        await expect.poll(async () => (await ui(cdp)).toast).toContain(
          'Winnow restored the pop-up. Check whether your last action worked before trying again.');
        expect(await page.evaluate(() => (window as unknown as {buttonAttempts:number}).buttonAttempts)).toBe(1);
      } else {
        await expect.poll(async () => (await ui(cdp)).toast).toContain(rebuilt ? 'was not applied' : 'Not hidden');
      }
      expect(await rect(page, '#notice')).toBeTruthy();
      expect(await page.evaluate(() => (window as unknown as { filmTouched: boolean }).filmTouched)).toBe(false);
      await expect.poll(async () => (await hideRules(app)).length).toBe(rebuilt ? 1 : 0);
      await page.close();
    }
  });
}

for (const keyboard of [false, true]) {
  test(`notice stays visible after native dialog closes by ${keyboard ? 'keyboard' : 'mouse'} pick`, async () => {
    const { page, tabId } = await open(app, `http://seaside.test:${port}/layout/native-dialog`);
    await pick(app, tabId);
    await sleep(150);
    if (keyboard) await page.keyboard.press('Enter');
    else {
      const b = (await rect(page, '#sheet h2'))!;
      await page.mouse.move(b.x + 40, b.y + 12);
      await page.mouse.click(b.x + 40, b.y + 12);
    }
    const message = page.locator('[data-winnow-toast] [role=status]');
    await expect(message).toContainText('Checking', { timeout: 750 });
    await expect(message).toBeVisible({ timeout: 500 });
    await expect(message).toContainText('Hidden.');
    const undo = message.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeVisible();
    if (keyboard) {
      await expect(undo).toBeFocused();
      await page.keyboard.press('Enter');
    } else await undo.click();
    await expect(page.locator('#sheet')).toBeVisible();
    await expect(message).toContainText('Shown again');
    await expect(message).toBeVisible();
    await expect.poll(async () => (await hideRules(app)).length).toBe(0);
    await page.close();
  });
}

test('notice clears when a previously reported rule fails again', async () => {
  const { page, tabId } = await choose(fixture());
  await expect.poll(async () => (await hideRules(app)).length).toBe(1);
  pages['/paper'] = fixture("document.addEventListener('keydown',e=>{if(e.key==='PageDown')e.preventDefault()})");
  const message = page.locator('[data-winnow-toast] [role=status]');
  for (const first of [true, false]) {
    await page.reload();
    await expect(message).toContainText('Winnow hid');
    await page.keyboard.press('PageDown');
    await expect(page.locator('#notice')).toBeVisible();
    if (first) await expect(message).toContainText('was not applied');
    else await expect(message).toBeHidden({ timeout: 1000 });
  }
  const panel = await app.context.newPage();
  await panel.goto(`chrome-extension://${app.extensionId}/popup.html?tab=${tabId}`);
  await expect(panel.locator('#popup-rule-text')).toContainText('skipped a saved rule');
  await expect(panel.locator('#popup-show')).toBeHidden();
  await expect(panel.locator('#popup-remove')).toBeVisible();
  await panel.close();
  await page.bringToFront();
  pages['/paper'] = fixture();
  for (let i = 0; i < 3; i++) {
    await page.reload();
    await expect(message).toContainText('Winnow hid');
    await expect(page.locator('#notice')).toBeHidden();
  }
  await page.reload();
  await sleep(1300);
  await expect(page.locator('#notice')).toBeHidden();
  await expect(message).toBeHidden();
  await page.close();
});

for (const where of ['settings', 'toolbar']) {
  test(`notice clears after rule removal from the ${where}`, async () => {
    const { page, tabId } = await choose(fixture());
    await expect.poll(async () => (await hideRules(app)).length).toBe(1);
    await page.reload();
    const message = page.locator('[data-winnow-toast] [role=status]');
    await expect(message).toContainText('Winnow hid');
    const panel = await app.context.newPage();
    await panel.goto(`chrome-extension://${app.extensionId}/${where === 'settings' ? 'options.html#corrections' : 'popup.html?tab=' + tabId}`);
    await panel.locator(where === 'settings' ? '#rules-list button' : '#popup-remove').click();
    await expect(page.locator('#notice')).toBeVisible();
    await expect(message).toBeHidden({ timeout: 1000 });
    expect(await hideRules(app)).toHaveLength(0);
    await panel.close();
    await page.close();
  });
}

test('a page trapping Tab on the notice after a keyboard pick rolls back too', async () => {
  pages['/paper'] = fixture("document.addEventListener('keydown',e=>{if(e.key==='Tab') e.preventDefault()}, true)");
  const { page, tabId } = await open(app, `http://seaside.test:${port}/paper`);
  await pick(app, tabId);
  await sleep(150);
  await page.keyboard.press('Enter');
  const message = page.locator('[data-winnow-toast] [role=status]');
  await expect(message.getByRole('button', { name: 'Undo' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(message).toContainText('Not hidden', { timeout: 1300 });
  await expect(page.locator('#notice')).toBeVisible();
  await expect.poll(async () => (await hideRules(app)).length).toBe(0);
  await page.close();
});

test('a skipped-rule notice clears if the rule is removed elsewhere', async () => {
  const { page } = await choose(fixture());
  await expect.poll(async () => (await hideRules(app)).length).toBe(1);
  pages['/paper'] = fixture(unsafe['SVG filter']);
  await page.reload();
  const message = page.locator('[data-winnow-toast] [role=status]');
  await expect(message).toContainText('was not applied');
  const panel = await app.context.newPage();
  await panel.goto(`chrome-extension://${app.extensionId}/options.html#corrections`);
  await panel.locator('#rules-list button').click();
  await expect.poll(async () => (await hideRules(app)).length).toBe(0);
  await expect(message).toBeHidden({ timeout: 1000 });
  await expect(page.locator('#notice')).toBeVisible();
  await panel.close();
  await page.close();
});

test('a disabled offer and a button handling its own click do not imply the page is locked', async () => {
  const { page, cdp } = await choose(fixture(`
    article.insertAdjacentHTML('afterbegin', '<article><section><button disabled>Sold out</button><input disabled placeholder="Available next week"></section><a href="#other">Other routes</a></article>');
    article.querySelector('button:enabled').addEventListener('click',e=>{e.preventDefault();e.stopPropagation();article.dataset.click='yes'});
  `));
  await expect.poll(async () => (await ui(cdp)).toast).toContain('Hidden.');
  await page.locator('main button:enabled').click();
  await sleep(350);
  expect(await page.locator('main').getAttribute('data-click')).toBe('yes');
  expect(await rect(page, '#notice')).toBeNull();
  await page.close();
});

for (const lock of ['readOnly', 'cancelled keys', 'refocus', 'typing blur', 'typing redirect', 'capture click']) {
  test(`revisit restores dismissal when the page blocks ${lock}`, async () => {
    const base = `
      const search=article.querySelector('input'), home=article.querySelector('a');
      search.type='search';
      let modal=true;
      box.querySelector('button').onclick=()=>{modal=false;search.readOnly=false;box.remove();cover.remove();body.style.overflow=''};
      article.querySelector('button').onclick=()=>article.dataset.saved='yes';
    `;
    const script = {
      readOnly: 'search.readOnly=true',
      'cancelled keys': "document.addEventListener('keydown',e=>{if(modal && e.target===search)e.preventDefault()},true)",
      refocus: "search.onfocus=()=>setTimeout(()=>{if(modal)home.focus()},120)",
      'typing blur': "search.oninput=()=>setTimeout(()=>{if(modal)search.blur()},130)",
      'typing redirect': "search.oninput=()=>setTimeout(()=>{if(modal)home.focus()},130)",
      'capture click': "document.addEventListener('click',e=>{if(modal&&article.contains(e.target))e.stopPropagation()},true)",
    }[lock];
    const { page, cdp } = await choose(fixture(base));
    await expect.poll(async () => (await hideRules(app)).length).toBe(1);
    pages['/paper'] = fixture(base + script);
    await page.reload();
    await expect(page.locator('#notice')).toBeHidden();
    await sleep(2700);
    const search = page.locator('main input');
    if (lock === 'capture click') await page.locator('main button').click();
    else {
      await search.click();
      await sleep(350);
      if (lock !== 'refocus') await page.keyboard.type('rail', { delay: 85 });
    }
    await expect.poll(async () => (await ui(cdp)).toast).toContain(
      ['readOnly', 'cancelled keys', 'capture click'].includes(lock) ? 'restored the pop-up' : 'was not applied');
    await expect(page.locator('#notice')).toBeVisible();
    expect(await hideRules(app)).toHaveLength(1);
    if (lock === 'readOnly') await expect(search).toHaveAttribute('readonly', '');
    await page.locator('#notice button').click();
    await search.fill('');
    await search.click();
    await page.keyboard.type('bay');
    await expect(search).toHaveValue('bay');
    await page.locator('main button').click();
    await expect(page.locator('main')).toHaveAttribute('data-saved', 'yes');
    await page.close();
  });
}

test('ordinary typing, copy-only fields and delegated buttons stay usable', async () => {
  const { page, cdp } = await choose(fixture(`
    article.querySelector('input').type='search';
    article.insertAdjacentHTML('beforeend','<input readonly value="Code123">');
    document.addEventListener('click',e=>{if(e.target.matches('main button')){e.stopPropagation();e.preventDefault();article.querySelector('p').textContent='Saved'}},true);
  `));
  await expect.poll(async () => (await ui(cdp)).toast).toContain('Hidden.');
  await page.locator('main input[readonly]').click();
  await page.keyboard.press('Control+a');
  await page.locator('main input:not([readonly])').click();
  await page.keyboard.type('rail', {delay:90});
  await expect(page.locator('main input').first()).toHaveValue('rail');
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('main a')).toBeFocused();
  await page.locator('main button').click();
  await expect(page.locator('main p')).toHaveText('Saved');
  await sleep(300);
  await expect(page.locator('#notice')).toBeHidden();
  await page.close();
});

test('a late page-wide glass layer reverses a pick before promising success', async () => {
  const { page, cdp } = await choose(fixture(`
    const style=document.createElement('style');
    style.textContent='.glass::after{content:"";position:fixed;inset:0;z-index:90;background:#123a;backdrop-filter:blur(6px);pointer-events:none}';
    document.head.append(style);
  `));
  await expect.poll(async () => (await ui(cdp)).toast).toMatch(/Checking.*Undo/);
  await sleep(550);
  expect((await ui(cdp)).toast).not.toContain('Hidden.');
  const delay = await page.evaluate(async () => {
    const notice = document.getElementById('notice')!;
    const now = performance.now();
    document.body.classList.add('glass');
    while ((!notice.getClientRects().length || getComputedStyle(notice).visibility === "hidden") && performance.now() - now < 2500)
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    return performance.now() - now;
  });
  await expect.poll(async () => (await ui(cdp)).toast).toContain('Not hidden');
  await expect.poll(async () => (await hideRules(app)).length).toBe(0);
  expect(delay).toBeLessThan(600);
  await page.close();
});
