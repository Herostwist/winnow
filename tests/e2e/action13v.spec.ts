// After three applications, no introductory notice can mask a lost task.
// Pair each real action with a healthy visit, an intercepted one and a
// deliberate retry after native dismissal. The extension never retries it.
import { expect, test, type Page } from '@playwright/test';
import { hideRules, open, pick, reset10, setup10, sleep, ui, type App } from './ui10-helpers.ts';

const pages: Record<string, string> = {};
let app: App, port: number, close: () => Promise<void>;
test.beforeAll(async () => { ({ app, port, close } = await setup10('manual', pages)); });
test.afterAll(async () => close?.());
test.beforeEach(() => reset10(app));

interface Task {
  name: string;
  markup: string;
  behavior: string;
  key: string;
}

const tasks: Task[] = [
  {
    name: 'switch', key: 'Space',
    markup: '<div role="switch" tabindex="0" aria-checked="false" id="task">Available only</div>',
    behavior: `task.onkeydown=e=>{
      if(e.key!==' ')return;
      e.preventDefault(); task.setAttribute('aria-checked','true'); done()
    }`,
  },
  {
    name: 'tabs', key: 'ArrowRight',
    markup: '<div role="tablist"><button role="tab" aria-selected="true" id="task">List</button>' +
      '<button role="tab" aria-selected="false" id="grid" tabindex="-1">Grid</button></div>',
    behavior: `task.onkeydown=e=>{
      if(e.key!=='ArrowRight')return;
      e.preventDefault();task.ariaSelected='false';grid.ariaSelected='true';grid.focus();done()
    }`,
  },
  ...['End', 'PageUp'].map(key => ({
    name: 'range ' + key, key,
    markup: '<section role="application"><label>Contrast <input type="range" id="task" value="30"></label></section>',
    behavior: 'task.oninput=()=>done()',
  })),
  {
    name: 'line break', key: 'Enter',
    markup: '<label>Message <textarea id="task">Hello</textarea></label>',
    behavior: `task.onbeforeinput=e=>{if(blocked() && e.inputType==='insertLineBreak')e.preventDefault()};
      task.oninput=()=>done()`,
  },
  {
    name: 'collapsed search', key: 'Enter',
    markup: '<form><label>From <input id="task" type="search" value="York" role="combobox" ' +
      'aria-expanded="false" aria-controls="towns"></label><ul id="towns" hidden><li>York</li></ul></form>',
    behavior: 'task.form.onsubmit=e=>{e.preventDefault();done()}',
  },
  {
    name: 'redrawn action group', key: 'click',
    markup: '<div id="row"><span>4 pm</span><div><button id="task">Hold ticket</button>' +
      '<output id="receipt"></output></div></div>',
    behavior: `document.onclick=e=>{
      if(e.target.id!=='task')return;
      const copy=row.cloneNode(true);
      if(!blocked()){copy.querySelector('output').textContent='Ticket held';record()}
      row.replaceWith(copy)
    }`,
  },
  {
    name: 'unrelated stock', key: 'Enter',
    markup: '<button id="task">Apply offer</button><output id="receipt"></output><p id="stock">Checking</p>',
    behavior: `task.onclick=()=>{
      setTimeout(()=>stock.textContent='3 remaining',180);
      if(!blocked())done()
    }`,
  },
  {
    name: 'irregular acknowledgement', key: 'Enter',
    markup: '<button id="task">Send invite</button><output id="receipt"></output>',
    behavior: `document.addEventListener('click',e=>{
      if(e.target!==task)return;
      e.stopPropagation();task.ariaBusy='true';
      setTimeout(()=>{
        task.removeAttribute('aria-busy');
        if(blocked())receipt.textContent='Invite not sent';
        else done('Invite sent')
      },1750)
    },true)`,
  },
];

function fixture(item: Task, guarded: boolean) {
  const intercept = ['switch', 'tabs', 'collapsed search'].includes(item.name) || item.name.startsWith('range ');
  return `<!doctype html><html lang="en"><style>
    body{overflow:hidden;margin:0;font:17px/1.6 system-ui}main{max-width:660px;margin:50px auto}
    button,input,textarea{font:inherit}
    #wall{position:fixed;inset:0;background:#1438;z-index:20}
    #sheet{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:21;
      padding:28px;width:380px;background:white}
  </style><main><h1>Library classes</h1>
    ${item.markup}${item.markup.includes('<output') ? '' : '<output id="receipt"></output>'}
    ${'<p>Meet the group in the reading room on the first floor.</p>'.repeat(30)}
  </main>
  <div id="wall"></div><aside role="dialog" id="sheet" aria-label="New releases">
    <h2>New releases</h2><p>Get updates by email.</p><button id="later">Later</button>
  </aside>
  <script>
    let openSheet=true,count=0;
    const blocked=()=>openSheet && ${guarded};
    const record=()=>document.body.dataset.count=String(++count);
    const done=(message='Confirmed')=>{record();receipt.textContent=message};
    later.onclick=()=>{openSheet=false;sheet.remove();wall.remove();document.body.style.overflow=''};
    for (const event of ['keydown','input','beforeinput','click']) {
      addEventListener(event,e=>{if(!e.isTrusted)document.body.dataset.fake=event},true)
    }
    if(${intercept})document.addEventListener('keydown',e=>{
      if(blocked() && e.target===task && e.key===${JSON.stringify(item.key === 'Space' ? ' ' : item.key)}){
        e.preventDefault();e.stopPropagation()
      }
    },true);
    ${item.behavior}
  </script></html>`;
}

async function act(page: Page, key: string) {
  const target = page.locator('#task');
  if (key === 'click') await target.click();
  else {
    await target.focus();
    await page.keyboard.press(key);
  }
}

for (const item of tasks) {
  test('a saved pop-up stays recoverable for ' + item.name, async () => {
    pages['/classes'] = fixture(item, false);
    const { page, cdp, tabId } = await open(app, `http://classes.test:${port}/classes`, 1060, 750);
    try {
      await pick(app, tabId);
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await ui(cdp)).toast).toContain('Hidden.');
      for (let i = 0; i < 3; i++) {
        await page.reload();
        await expect.poll(async () => (await ui(cdp)).toast).toContain('Undo');
      }
      const body = page.locator('body'), sheet = page.locator('#sheet');
      for (const guarded of [false, true]) {
        pages['/classes'] = fixture(item, guarded);
        await page.reload();
        await expect(sheet).toBeHidden();
        await sleep(2400);
        expect((await ui(cdp)).toast).toBe('');
        await act(page, item.key);
        await sleep(2450);
        await expect(sheet).toBeHidden();
        if (guarded) {
          await expect(body).not.toHaveAttribute('data-count');
          expect((await ui(cdp)).toast).toContain('Show it again');
          // A row redraw can leave the document body focused. Reach the
          // extension button with Tab from the current action.
          await page.locator('#task').focus();
          await page.keyboard.press('Tab');
          await page.keyboard.press('Enter');
          await expect(page.locator('#later')).toBeFocused();
          await page.keyboard.press('Enter');
          await expect(body).not.toHaveAttribute('data-count');
          await act(page, item.key);
        } else expect((await ui(cdp)).toast).toBe('');
        await expect(body).toHaveAttribute('data-count', '1');
        await expect(body).not.toHaveAttribute('data-fake');
        expect(await hideRules(app)).toHaveLength(1);
      }
    } finally { await page.close(); }
  });
}
