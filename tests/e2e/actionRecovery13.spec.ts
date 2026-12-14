// A site can intercept input without blocking the task, or handle a click
// without doing anything. Use trusted input and measure the site's own result.
import { expect, test } from '@playwright/test';
import { hideRules, open, pick, reset10, setup10, sleep, ui, type App } from './ui10-helpers.ts';

const pages: Record<string, string> = {};
let app: App, port: number, close: () => Promise<void>;
test.beforeAll(async () => { ({ app, port, close } = await setup10('manual', pages)); });
test.afterAll(async () => close?.());
test.beforeEach(() => reset10(app));

function pageWith(control: string, behavior: string): string {
  return `<!doctype html><html lang="en"><style>
    body{overflow:hidden;font:17px/1.5 system-ui;margin:0}
    button,input,textarea{font:inherit}
    main{margin:32px auto;max-width:720px}
    #glass{position:fixed;inset:0;background:#2234;z-index:9}
    #box{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);
      background:white;z-index:10;padding:25px;width:380px}
  </style>
  <main><h1>Saturday workshops</h1>
    <section>${control}<output id="reply"></output></section>
    ${'<p>The studio is open all weekend for pottery workshops.</p>'.repeat(30)}
  </main>
  <div id="glass"></div>
  <aside id="box" role="dialog" aria-label="Workshop news">
    <h2>Weekly updates</h2><p>Get news about upcoming workshops.</p>
    <button id="later">Maybe later</button>
  </aside>
  <script>
    let active = true, count = 0;
    later.onclick = () => { active = false; box.remove(); glass.remove(); document.body.style.overflow = '' };
    for (const event of ['keydown','click','beforeinput']) {
      window.addEventListener(event,e=>{ if(!e.isTrusted) document.body.dataset.fake=event },true);
    }
    const done = () => { reply.textContent = 'Booked ' + (++count); document.body.dataset.count = String(count) };
    task.onclick = () => { if (task.tagName==='BUTTON') done() };
    ${behavior}
  </script></html>`;
}

async function fourthVisit(control: string, behavior: string) {
  pages['/classes'] = pageWith(control, '');
  const view = await open(app, `http://craft.test:${port}/classes`, 1080, 766);
  const { page, cdp } = view;
  await pick(app, view.tabId);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await ui(cdp)).toast).toContain('Hidden.');
  for (let i = 0; i < 3; i++) {
    await page.reload();
    await expect.poll(async () => (await ui(cdp)).toast).toContain('Undo');
  }
  pages['/classes'] = pageWith(control, behavior);
  await page.reload();
  await expect(page.locator('#box')).toBeHidden();
  await sleep(2500);
  expect((await ui(cdp)).toast).toBe('');
  await page.keyboard.press('Tab');
  await expect(page.locator('#task')).toBeFocused();
  return view;
}

for (const [name, control] of [
  ['one-letter field', '<label>Group <input id="task" maxlength="1"></label>'],
  ['application editor', '<div role="application"><textarea aria-label="Notes" id="task"></textarea></div>'],
] as const) {
  test(`one cancelled edit offers recovery without leaving the ${name}`, async () => {
    const { page, cdp } = await fourthVisit(control, 'task.onbeforeinput=e=>{if(active)e.preventDefault()}');
    try {
      await page.keyboard.type('A');
      await expect.poll(async () => (await ui(cdp)).toast).toContain('Show it again');
      await expect(page.locator('#task')).toBeFocused();
      await expect(page.locator('#task')).toHaveValue('');
      await expect(page.locator('#box')).toBeHidden();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(page.locator('#later')).toBeFocused();
      await page.keyboard.press('Enter');
      await page.locator('#task').focus();
      await page.keyboard.type('B');
      await expect(page.locator('#task')).toHaveValue('B');
      expect(await hideRules(app)).toHaveLength(1);
      await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    } finally { await page.close(); }
  });
}

for (const event of [false, true]) {
  test(`custom replacement stays quiet with ${event ? 'an' : 'no'} application input event`, async () => {
    const { page, cdp } = await fourthVisit('<label>Reference <input id="task"></label>', `
      task.onbeforeinput=e=>{
        e.preventDefault();
        task.value+=e.data.toUpperCase();
        ${event ? 'task.dispatchEvent(new Event("input",{bubbles:true}))' : ''}
      }`);
    try {
      await page.keyboard.type('box', { delay: 110 });
      await sleep(1100);
      await expect(page.locator('#task')).toHaveValue('BOX');
      await expect(page.locator('#task')).toBeFocused();
      await expect(page.locator('#box')).toBeHidden();
      expect((await ui(cdp)).toast).toBe('');
    } finally { await page.close(); }
  });
}

for (const capture of ['window', 'document']) for (const success of [false, true]) {
  test(`${capture} capture with ${success ? 'a slow booking' : 'a transient busy state'}`, async () => {
    const { page, cdp } = await fourthVisit('<button id="task">Book place</button>', `
      ${capture}.addEventListener('click',e=>{
        if (active && e.target===task) {
          e.stopPropagation();
          task.setAttribute('aria-busy','true');
          setTimeout(()=>{
            task.removeAttribute('aria-busy');
            ${success ? 'done()' : ''}
          },${success ? 1850 : 410});
        }
      },true)`);
    try {
      await page.keyboard.press('Enter');
      await sleep(2500);
      await expect(page.locator('#task')).toBeFocused();
      await expect(page.locator('#box')).toBeHidden();
      if (success) {
        expect((await ui(cdp)).toast).toBe('');
      } else {
        await expect(page.locator('#reply')).toBeEmpty();
        expect((await ui(cdp)).toast).toContain('Show it again');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Enter');
        await expect(page.locator('#later')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.locator('#reply')).toBeEmpty();
        await page.locator('#task').click();
      }
      await expect(page.locator('#reply')).toHaveText('Booked 1');
      expect(await hideRules(app)).toHaveLength(1);
      await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    } finally { await page.close(); }
  });
}

for (const method of ['keyboard', 'pointer']) for (const saved of [false, true]) {
  test(`synchronous window capture via ${method} ${saved ? 'confirms a new booking' : 'leaves a stale confirmation'}`, async () => {
    const { page, cdp } = await fourthVisit('<button id="task">Book place</button>', `
      ${saved ? '' : "reply.textContent='Booked 1';"}
      window.addEventListener('click',e=>{
        if (active && e.target===task) {
          e.stopPropagation();
          ${saved ? 'done()' : ''}
        }
      },true)`);
    try {
      if (method === 'keyboard') await page.keyboard.press('Enter');
      else await page.locator('#task').click();
      await sleep(2550);
      await expect(page.locator('#reply')).toHaveText('Booked 1');
      expect(await page.locator('body').getAttribute('data-count')).toBe(saved ? '1' : null);
      if (saved) {
        await expect(page.locator('#box')).toBeHidden();
        expect((await ui(cdp)).toast).toBe('');
      } else {
        expect((await ui(cdp)).toast).toContain('Check whether');
        if (!await page.locator('#box').isVisible()) {
          expect((await ui(cdp)).toast).toContain('Show it again');
          await page.keyboard.press('Tab');
          await page.keyboard.press('Enter');
        }
        await expect(page.locator('#box')).toBeVisible();
      }
      await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    } finally { await page.close(); }
  });
}

// Exercise ordinary inputs after the introductory three rule notices.
// Keep the site in charge of its own dismissal and of the second action.
const cancelKey = (key: string) =>
  `task.onkeydown=e=>{if(active && e.key==='${key}') e.preventDefault()}`;

for (const [kind, widget, key, guard] of [
  ['choice', '<input id="task" type="radio" name="size" checked><input type="radio" name="size">', 'ArrowRight', cancelKey('ArrowRight')],
  ['slider', '<input id="task" type="range" value="24">', 'ArrowRight', cancelKey('ArrowRight')],
  ['quantity', '<input id="task" type="number" value="5">', 'ArrowUp', cancelKey('ArrowUp')],
  ['deletion', '<input id="task" value="Clay!">', 'Backspace',
    'task.onbeforeinput=e=>{if(active && e.inputType==="deleteContentBackward") e.preventDefault()}'],
  ['form submit', '<form><input id="task" value="Stoneware"><button>Find classes</button></form>', 'Enter',
    cancelKey('Enter') + '; task.form.onsubmit=e=>{e.preventDefault();done()}'],
] as const) {
  test('saved popup recovery for a cancelled ' + kind, async () => {
    const { page, cdp } = await fourthVisit(widget, guard + '; document.oninput=done');
    const attempt = async () => {
      if (key === 'Backspace') await page.keyboard.press('End');
      await page.keyboard.press(key);
    };
    try {
      await attempt();
      await expect.poll(async () => (await ui(cdp)).toast).toContain('Show it again');
      await expect(page.locator('#reply')).toBeEmpty();
      await expect(page.locator('#task')).toBeFocused();
      if (key === 'Enter') await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(page.locator('#later')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#reply')).toBeEmpty();
      await page.locator('#task').focus();
      await attempt();
      await expect(page.locator('#reply')).toHaveText('Booked 1');
      await expect(page.locator('body')).not.toHaveAttribute('data-fake');
      expect(await hideRules(app)).toHaveLength(1);
    } finally { await page.close(); }
  });
}

for (const kind of ['Tab', 'disabled', 'replacement'] as const) {
  test('saved popup recovery after focus leaves a button — ' + kind, async () => {
    const behavior = {
      Tab: '',
      disabled: 'task.disabled=true;setTimeout(()=>task.disabled=false,380)',
      replacement: 'task.replaceWith(task.cloneNode(true))',
    }[kind];
    const { page, cdp } = await fourthVisit('<button id="task">Reserve</button><a id="next" href="#info">Info</a>', `
      task.onclick=null;
      document.onclick=e=>{
        if(e.target.id!=="task")return;
        if(!active){done();return}
        ${behavior}
      }`);
    try {
      if (kind === 'Tab') {
        await page.keyboard.press('Enter');
        await page.keyboard.press('Tab');
      } else await page.locator('#task').click();
      await expect.poll(async () => (await ui(cdp)).toast).toContain('Show it again');
      await expect(page.locator('#reply')).toBeEmpty();
      if (kind === 'Tab') await expect(page.locator('#next')).toBeFocused();
      else await page.locator('#next').focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(page.locator('#later')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#reply')).toBeEmpty();
      await page.locator('#task').click();
      await expect(page.locator('#reply')).toHaveText('Booked 1');
      await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    } finally { await page.close(); }
  });
}

for (const completed of [true, false]) {
  test('saved popup delegated acknowledgement — ' + (completed ? 'confirmed' : 'negative'), async () => {
    const { page, cdp } = await fourthVisit('<button id="task">Queue statement</button>', `
      document.addEventListener('click',e=>{
        if(e.target!==task)return;
        e.stopPropagation();
        task.setAttribute('aria-busy','true');
        setTimeout(()=>{
          task.removeAttribute('aria-busy');
          ${completed ? 'done();' : ''}
          reply.textContent='${completed ? 'Statement queued' : 'Statement not queued'}';
        }, 1840);
      },true)`);
    try {
      await page.keyboard.press('Enter');
      await sleep(2450);
      await expect(page.locator('#box')).toBeHidden();
      await expect(page.locator('#reply')).toHaveText(completed ? 'Statement queued' : 'Statement not queued');
      expect(await page.locator('body').getAttribute('data-count')).toBe(completed ? '1' : null);
      if (completed) expect((await ui(cdp)).toast).toBe('');
      else expect((await ui(cdp)).toast).toContain('Show it again');
      await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    } finally { await page.close(); }
  });
}

for (const kind of ['select', 'app button']) {
  test('saved popup reversal explains the restored ' + kind, async () => {
    const select = kind === 'select';
    const { page, cdp } = await fourthVisit(select ?
      '<select id="task" size="2"><option selected>AM</option><option>PM</option></select>' :
      '<div role="application"><button id="task">Rotate</button></div>', select ?
        cancelKey('ArrowDown') + ';task.onchange=done' :
        'document.addEventListener("click",e=>{if(active && e.target===task){e.preventDefault();e.stopPropagation()}},true)');
    const key = select ? 'ArrowDown' : 'Enter';
    try {
      await page.keyboard.press(key);
      await expect(page.locator('#box')).toBeVisible();
      await expect.poll(async () => (await ui(cdp)).toast).toContain('restored the pop-up');
      await expect(page.locator('#reply')).toBeEmpty();
      await expect(page.locator('#task')).not.toBeFocused();
      if (!await page.locator('#later').evaluate(el=>el.matches(':focus'))) await page.keyboard.press('Tab');
      await expect(page.locator('#later')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#reply')).toBeEmpty();
      await page.locator('#task').focus();
      await page.keyboard.press(key);
      await expect(page.locator('#reply')).toHaveText('Booked 1');
      await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    } finally { await page.close(); }
  });
}

// A control can handle a real click without completing it. The site
// deliberately ignores the request while the newsletter is open.
for (const result of ['blur', 'stock', 'autosave', 'completed'] as const) {
  test('direct booking and independent feedback — ' + result, async () => {
    const script = {
      blur: 'task.blur()',
      stock: 'stock.textContent="Only two places left"',
      autosave: 'draft.textContent="Saved"',
      completed: 'done()',
    }[result];
    const { page, cdp } = await fourthVisit(
      '<button id="task">Reserve seat</button><span id="stock"></span>' +
      '<aside><section>Draft notes <output id="draft"></output></section></aside>',
      `task.onclick=()=>{ if (!active) {done();return} ${script} }`);
    try {
      await page.keyboard.press('Enter');
      await sleep(2450);
      await expect(page.locator('#box')).toBeHidden();
      if (result === 'completed') {
        expect((await ui(cdp)).toast).toBe('');
      } else {
        await expect(page.locator('#reply')).toBeEmpty();
        expect((await ui(cdp)).toast).toContain('Show it again');
        await page.locator('#task').focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Enter');
        await expect(page.locator('#later')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.locator('#reply')).toBeEmpty();
        await page.locator('#task').click();
      }
      await expect(page.locator('#reply')).toHaveText('Booked 1');
      await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    } finally { await page.close(); }
  });
}
