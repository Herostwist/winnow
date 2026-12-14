// r13l1. Exercise the same control with a working hide, an intercepted
// action on a saved visit and the site's own dismissal. Never replay a save.
import { expect, test, type Page } from '@playwright/test';
import { hideRules, open, pick, reset10, setup10, sleep, ui, type App } from './ui10-helpers.ts';

const pages: Record<string, string> = {};
let app: App, port: number, close: () => Promise<void>;
test.beforeAll(async () => { ({ app, port, close } = await setup10('manual', pages)); });
test.afterAll(async () => close?.());
test.beforeEach(() => reset10(app));

interface Case {
  name: string;
  markup: string;
  setup?: string;
  block: string;
  key?: string;
  pause?: boolean;
  skipped?: boolean;
}

function article(item: Case, guarded: boolean): string {
  return `<!doctype html><html lang="en"><style>
    body{margin:0;font:17px/1.4 system-ui;overflow:hidden}
    main{max-width:720px;margin:auto}button,input,select,summary{font:inherit;padding:7px}
    section,[contenteditable]{padding:12px;background:#f8f5ec}output{display:block}
    #cover{position:fixed;inset:0;z-index:30;background:#1127}
    #offer{position:fixed;z-index:31;left:50%;top:50%;transform:translate(-50%,-50%);
      width:410px;background:white;padding:24px;border-radius:10px}
  </style>
  <main><h1>What's on at the pier</h1><button id="start">See dates</button>
    <section>${item.markup}</section>
    <button id="next">Continue</button><output id="result"></output>
    ${'<p>There is a free bus to the station at the end of each performance.</p>'.repeat(25)}
  </main>
  <div id="cover"></div>
  <aside id="offer" role="dialog" aria-labelledby="news"><h2 id="news">Summer events</h2>
    <p>Hear about new shows and the box office opening times.</p><button id="later">Not now</button>
  </aside>
  <script>
    let live = true;
    const accept = () => result.textContent = 'Received';
    const guarded = ${guarded};
    later.onclick = () => {
      live = false;
      document.querySelectorAll('fieldset').forEach(f => f.disabled = false);
      cover.remove(); offer.remove(); document.body.style.overflow = '';
    };
    for (const type of ['keydown','input','click','beforeinput'])
      window.addEventListener(type, e => { if (!e.isTrusted) document.body.dataset.fake = type }, true);
    document.addEventListener('input', accept, true);
    ${item.setup ?? ''}
    if (guarded) { ${item.block} }
  </script></html>`;
}

const cancel = 'document.addEventListener("beforeinput",e=>{if(live)e.preventDefault()},true)';
const editor = '<div id="task" contenteditable="true" role="textbox" aria-label="Quick reply"></div>';
const cases: Case[] = [
  {
    name: 'component input', markup: '<song-list></song-list>',
    setup: `document.querySelector('song-list').attachShadow({mode:'open'}).innerHTML =
      '<label>Find song <input id="task" type="search"></label>'`, block: cancel,
  },
  { name: 'editable reply', markup: editor, block: cancel },
  { name: 'passcode', markup: '<label>Passcode <input id="task" type="password" autocomplete="off"></label>', block: cancel },
  {
    name: 'gallery', markup: '<div id="task" tabindex="0" role="group" aria-label="Photo gallery">First</div>',
    key: 'ArrowRight', block: '',
    setup: `document.addEventListener('keydown',e=>{
      if(e.key!=='ArrowRight')return;
      e.stopPropagation(); e.preventDefault();
      if(!live||!guarded){ task.textContent='Next photo'; accept() }
    },true)`,
  },
  {
    name: 'native selection', markup: '<label>Mode <select size="2" id="task"><option>Off</option><option>On</option></select></label>',
    key: 'ArrowDown', setup: 'task.selectedIndex=-1',
    block: 'document.addEventListener("keydown",e=>{if(live&&e.key==="ArrowDown")e.preventDefault()},true)',
  },
  {
    name: 'expense disclosure', markup: '<details><summary id="task">Receipt</summary>Rail fare</details>',
    key: 'Enter', setup: 'task.parentElement.ontoggle=()=>{if(task.parentElement.open)accept()}',
    block: 'document.addEventListener("click",e=>{if(live&&e.target===task)e.preventDefault()},true)',
  },
  {
    name: 'intercepted link', markup: '<a href="#minutes" id="task">Minutes</a>', key: 'Enter', block: '',
    setup: 'task.onclick=e=>{e.preventDefault();if(!live||!guarded)accept()}',
  },
  {
    name: 'disabled fieldset', markup: '<fieldset><legend>Amount</legend><label>Other <input id="task" type="number"></label></fieldset>',
    block: 'task.closest("fieldset").disabled=true', skipped: true,
  },
  {
    name: 'late loss of focus', markup: '<label>Reference <input id="task"></label>',
    block: 'task.onfocus=()=>setTimeout(()=>{if(live)task.blur()},1200)', pause: true,
  },
];

async function choose(item: Case, guarded = false) {
  pages['/events'] = article(item, guarded);
  const view = await open(app, `http://pier.test:${port}/events`, 1060, 744);
  await pick(app, view.tabId);
  await view.page.keyboard.press('Enter');
  await expect.poll(async () => (await ui(view.cdp)).toast).toContain('Hidden.');
  return view;
}

async function attempt(page: Page, item: Case, guarded: boolean) {
  await page.locator('#start').click();
  await page.keyboard.press('Tab');
  if (guarded && item.skipped) return;
  await expect(page.locator('#task')).toBeFocused();
  if (item.pause && guarded) await sleep(1600);
  if (item.key) await page.keyboard.press(item.key);
  else await page.keyboard.type('374', { delay: 90 });
}

for (const item of cases) {
  test(`restore dismissal after blocked ${item.name} and preserve the working comparison`, async () => {
    const { page } = await choose(item);
    try {
      await attempt(page, item, false);
      await expect(page.locator('#result')).toHaveText('Received');
      await sleep(item.key === 'Enter' ? 1700 : 450);
      await expect(page.locator('#offer')).toBeHidden();
      pages['/events'] = article(item, true);
      await page.reload();
      await expect(page.locator('#offer')).toBeHidden();
      await sleep(2500);
      await attempt(page, item, true);
      await expect(page.locator('#offer')).toBeVisible({ timeout: 3500 });
      await expect(page.locator('#result')).toBeEmpty();
      if (item.skipped) await expect(page.locator('#task')).toBeDisabled();
      expect(await hideRules(app)).toHaveLength(1);
      await page.locator('#later').click();
      await attempt(page, item, false);
      await expect(page.locator('#result')).toHaveText('Received');
      await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    } finally { await page.close(); }
  });
}

test('an editor can handle beforeinput by applying its own edits', async () => {
  const item = { name: 'editor', markup: editor, block: '',
    setup: 'task.onbeforeinput=e=>{e.preventDefault();task.append("•")}' };
  const { page } = await choose(item);
  try {
    await attempt(page, item, false);
    await expect(page.locator('#task')).toHaveText('•••');
    await sleep(350);
    await expect(page.locator('#offer')).toBeHidden();
  } finally { await page.close(); }
});

test('a labelled checkbox can still control a disabled fieldset', async () => {
  const item = { name: 'member', markup: `<form><label><input id="agree" type="checkbox">Member</label>
    <fieldset disabled><label>Member number <input id="task"></label></fieldset></form>`,
    setup: 'agree.onchange=()=>task.closest("fieldset").disabled=!agree.checked', block: '' };
  const { page } = await choose(item);
  try {
    await page.locator('#start').click();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.locator('#next')).toBeFocused();
    await expect(page.locator('#task')).toBeDisabled();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Space');
    await page.keyboard.press('Tab');
    await expect(page.locator('#task')).toBeFocused();
    await page.keyboard.type('27');
    await expect(page.locator('#task')).toHaveValue('27');
    await expect(page.locator('#offer')).toBeHidden();
  } finally { await page.close(); }
});

for (const response of ['unrelated heading', 'delayed confirmation']) {
  test(`a delegated save with ${response} is never replayed`, async () => {
    const heading = response === 'unrelated heading';
    const item = { name: response, markup: '<button id="task">Save booking</button>', key: 'Enter',
      setup: 'let saved=0;const save=()=>result.textContent="Saved "+(++saved);task.onclick=save',
      block: `document.addEventListener('click',e=>{
        if(live&&e.target===task){
          e.stopPropagation();
          ${heading ? "setTimeout(()=>document.querySelector('h1').textContent='Now showing',240)" : 'setTimeout(save,1200)'}
        }
      },true)` };
    const { page, cdp } = await choose(item, true);
    try {
      await attempt(page, item, true);
      await sleep(2450);
      if (heading) {
        await expect(page.locator('#offer')).toBeVisible();
        await expect(page.locator('#result')).toBeEmpty();
        expect((await ui(cdp)).toast).toContain('Check whether your last action worked');
        await page.locator('#later').click();
        await page.locator('#task').click();
      } else {
        await expect(page.locator('#offer')).toBeHidden();
        expect((await ui(cdp)).toast).not.toContain('Check whether');
        expect(await hideRules(app)).toHaveLength(1);
      }
      await expect(page.locator('#result')).toHaveText('Saved 1');
      await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    } finally { await page.close(); }
  });
}

// An empty fragment is commonly a JS action, not a promise of navigation.
// Compare a page-level interceptor with a click delivered to the action.
for (const intercepted of [false,true]) {
  test('a placeholder link with no visible response — ' + (intercepted ? 'intercepted' : 'handled'), async () => {
    const item = {
      name:'Copy link', markup:'<a href="#" id="task">Copy link</a>', key:'Enter',
      setup:'window.copies=0; task.onclick=e=>{e.preventDefault(); if (e.isTrusted) window.copies++}',
      block:'document.addEventListener("click",e=>{if(live&&e.target===task){e.preventDefault();e.stopPropagation()}},true)',
    };
    const { page, cdp } = await choose(item, intercepted);
    try {
      await attempt(page,item,intercepted);
      await sleep(1850);
      const copies = () => page.evaluate(() => (window as unknown as {copies:number}).copies);
      expect(await copies()).toBe(intercepted ? 0 : 1);
      if (intercepted) {
        await expect(page.locator('#offer')).toBeVisible();
      } else {
        await expect(page.locator('#offer')).toBeHidden();
        expect((await ui(cdp)).toast).toContain('Show it again');
        await expect(page.locator('#task')).toBeFocused();
        await expect.poll(async () => (await hideRules(app)).length).toBe(1);
        await page.reload();
        await expect(page.locator('#offer')).toHaveAttribute('data-winnow','hide');
        expect(await copies()).toBe(0);
      }
      await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    } finally { await page.close(); }
  });
}

test('a blocked selection restores focus to the prompt before dismissal', async () => {
  const select = {
    name: 'month',
    markup: '<select size="3" id="task"><option>May</option><option>June</option><option>July</option></select>',
    block: 'document.addEventListener("keydown",e=>{if(live&&e.key==="ArrowDown")e.preventDefault()},true)',
    key: 'ArrowDown',
  };
  const {page} = await choose(select);
  try {
    pages['/events'] = article(select, true);
    await page.reload();
    await expect(page.locator('#offer')).toBeHidden();
    await sleep(2600);
    await page.locator('#task').focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#offer')).toBeFocused();
    await expect(page.locator('[data-winnow-toast]')).toContainText('restored the pop-up');
    await page.keyboard.press('Tab');
    await expect(page.locator('#later')).toBeFocused();
    await expect(page.locator('#offer')).not.toHaveAttribute('tabindex');
    await page.keyboard.press('Enter');
    await page.locator('#task').focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#result')).toHaveText('Received');
    await expect(page.locator('body')).not.toHaveAttribute('data-fake');
  } finally { await page.close(); }
});
