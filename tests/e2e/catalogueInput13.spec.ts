// Real Tab, typing and activation. The library site is the only code that can
// enable the field, dismiss the newsletter or complete a reservation.
import { expect, test, type Page } from '@playwright/test';
import { hideRules, open, pick, reset10, setup10, sleep, ui, type App } from './ui10-helpers.ts';

const pages: Record<string, string> = {};
let app: App, port: number, close: () => Promise<void>;
test.beforeAll(async () => { ({ app, port, close } = await setup10('manual', pages)); });
test.afterAll(async () => close?.());
test.beforeEach(() => reset10(app));

const combo = 'type="search" role="combobox" aria-expanded="true" aria-controls="options"';
const cancel = 'lookup.onbeforeinput = e => { if (modal) e.preventDefault() };';
const intercept = (delay?: number) => `
  document.addEventListener('click', e => {
    if (modal && e.target === reserve) {
      e.stopPropagation();
      ${delay ? `setTimeout(book, ${delay})` : ''}
    }
  }, true);`;

function fixture(script = '', field = 'type="number"', gate = ''): string {
  return `<!doctype html><html lang="en">
    <style>
      body{margin:0;font:17px/1.5 system-ui;overflow:hidden}
      header,main{width:740px;margin:auto} input,button{font:inherit}
      #shade{position:fixed;inset:0;background:#1128;z-index:80}
      #letter{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:420px;
        z-index:81;padding:30px;background:white;border-radius:10px}
    </style>
    <header><a href="#about">About</a></header>
    <main><h1>Reserve a book</h1>
      <form onsubmit="return false">
        ${gate}
        <label for="lookup">Catalogue number</label> <input id="lookup" ${field}>
        <button type="button" id="reserve">Save for later</button>
        <output id="result"></output>
        <ul id="options" role="listbox" hidden><li id="one" role="option">One</li><li id="two" role="option">Two</li></ul>
      </form>
      ${'<p>Books may be collected at the library on weekdays and Saturdays.</p>'.repeat(36)}
    </main>
    <div id="shade"></div>
    <aside id="letter" role="dialog" aria-labelledby="invite">
      <h2 id="invite">Library newsletter</h2><p>Read our latest acquisitions.</p><button id="later">Maybe later</button>
    </aside>
    <script>
      let modal = true, count = 0;
      const book = () => result.textContent = 'Saved ' + (++count);
      reserve.onclick = book;
      later.onclick = () => {
        modal = false; lookup.disabled = false;
        letter.remove(); shade.remove(); document.body.style.overflow = '';
      };
      for (const type of ['click', 'keydown', 'input', 'beforeinput'])
        window.addEventListener(type, e => { if (!e.isTrusted) document.body.dataset.fake = type }, true);
      ${script}
    </script></html>`;
}

async function choose(html: string) {
  pages['/reserve'] = html;
  const view = await open(app, `http://catalogue.test:${port}/reserve`, 1040, 760);
  await pick(app, view.tabId);
  await view.page.keyboard.press('Enter');
  await expect.poll(async () => (await ui(view.cdp)).toast).toContain('Hidden.');
  return view;
}

async function attempt(page: Page) {
  await page.locator('#lookup').click();
  await page.keyboard.type('60128', { delay: 75 });
}

for (const [name, attrs] of [['number', 'type="number"'], ['expanded combobox', combo]] as const) {
  test(`recover cancelled edits in ${name} fields after three working visits`, async () => {
    const { page, cdp } = await choose(fixture('', attrs));
    for (let visit = 1; visit <= 4; visit++) {
      if (visit === 4) pages['/reserve'] = fixture(cancel, attrs);
      await page.reload();
      await expect(page.locator('#letter')).toBeHidden();
      if (visit < 4) await expect.poll(async () => (await ui(cdp)).toast).toContain('Winnow hid');
      else await sleep(2600);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(page.locator('#lookup')).toBeFocused();
      await page.keyboard.type('60128', { delay: 75 });
      if (visit < 4) await expect(page.locator('#lookup')).toHaveValue('60128');
    }
    await expect(page.locator('#letter')).toBeVisible({ timeout: 2000 });
    await expect(page.locator('#lookup')).toHaveValue('');
    expect(await hideRules(app)).toHaveLength(1);
    await page.locator('#later').click();
    await attempt(page);
    await expect(page.locator('#lookup')).toHaveValue('60128');
    await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    await page.close();
  });
}

for (const method of ['Tab', 'pointer']) {
  test(`recover when a single disabled field blocks ${method}`, async () => {
    const { page } = await choose(fixture());
    pages['/reserve'] = fixture('lookup.disabled = true');
    await page.reload();
    await expect(page.locator('#letter')).toBeHidden();
    await sleep(2600);
    if (method === 'Tab') {
      await page.keyboard.press('Tab');
      await expect(page.locator('header a')).toBeFocused();
      await page.keyboard.press('Tab');
    } else {
      const r = (await page.locator('#lookup').boundingBox())!;
      await page.mouse.click(r.x + 15, r.y + 12);
    }
    await expect(page.locator('#letter')).toBeVisible({ timeout: 2000 });
    await expect(page.locator('#lookup')).toBeDisabled();
    await page.locator('#later').click();
    await attempt(page);
    await expect(page.locator('#lookup')).toHaveValue('60128');
    await page.close();
  });
}

test('a labelled opt-in can keep the field unavailable until checked', async () => {
  const { page } = await choose(fixture(`
    lookup.disabled = true;
    agree.onchange = () => lookup.disabled = !agree.checked;
  `, 'type="number"', '<label><input id="agree" type="checkbox">Reserve by number</label>'));
  // Reload to use the same initial focus as the blocked visit above.
  await page.reload();
  await expect(page.locator('#letter')).toBeHidden();
  await sleep(2600);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(page.locator('#agree')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('#reserve')).toBeFocused();
  await sleep(300);
  await expect(page.locator('#letter')).toBeHidden();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await page.keyboard.type('60128');
  await expect(page.locator('#lookup')).toHaveValue('60128');
  await page.close();
});

test('a combobox can handle its own edits by selecting suggestions', async () => {
  const { page } = await choose(fixture(`
    options.hidden = false;
    lookup.onbeforeinput = e => {
      e.preventDefault();
      lookup.setAttribute('aria-activedescendant', lookup.getAttribute('aria-activedescendant') === 'one' ? 'two' : 'one');
    };
  `, combo));
  await attempt(page);
  await expect(page.locator('#lookup')).toHaveAttribute('aria-activedescendant', 'one');
  await sleep(300);
  await expect(page.locator('#letter')).toBeHidden();
  await page.close();
});

for (const [method, delay] of [['keyboard', 675], ['pointer', 675], ['keyboard', 220], ['keyboard', 0]] as const) {
  test(`delegated ${method} activation with ${delay || 'no'} feedback`, async () => {
    const { page } = await choose(fixture());
    pages['/reserve'] = fixture(intercept(delay));
    await page.reload();
    await expect(page.locator('#letter')).toBeHidden();
    await sleep(2600);
    if (method === 'pointer') await page.locator('#reserve').click();
    else {
      for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
      await expect(page.locator('#reserve')).toBeFocused();
      await page.keyboard.press('Enter');
    }
    await sleep(1150);
    if (delay) await expect(page.locator('#letter')).toBeHidden({ timeout: 1000 });
    else {
      await expect(page.locator('#letter')).toBeVisible();
      await expect(page.locator('#result')).toBeEmpty();
      await page.locator('#later').click();
      await page.locator('#reserve').click();
    }
    await expect(page.locator('#result')).toHaveText('Saved 1');
    await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    await page.close();
  });
}

test('a delayed confirmation stays visible and quiet on a pick and on saved visits', async () => {
  for (const stored of [false, true]) {
    if (stored) await reset10(app);
    const delayed = fixture(intercept(1600));
    const { page, cdp } = await choose(stored ? fixture() : delayed);
    try {
      for (let visit = 0; visit < (stored ? 2 : 1); visit++) {
        if (stored) {
          pages['/reserve'] = delayed;
          await page.reload();
          await expect(page.locator('#letter')).toBeHidden();
        }
        await sleep(2600);
        await page.locator('#reserve').click();
        await expect(page.locator('#result')).toHaveText('Saved 1');
        await sleep(850);
        await expect(page.locator('#letter')).toBeHidden();
        expect((await ui(cdp)).toast).not.toContain('Check whether');
        expect(await hideRules(app)).toHaveLength(1);
        await expect(page.locator('#result')).toHaveText('Saved 1');
        await expect(page.locator('body')).not.toHaveAttribute('data-fake');
      }
    } finally {await page.close()}
  }
});

for (const change of ['hidden text', 'hidden branch', 'opened status']) {
  test('a delegated click needs observable feedback — ' + change, async () => {
    const result = change === 'opened status';
    const update = result
      ? "result.hidden=false;book()"
      : change === 'hidden text'
        ? "one.textContent='Suggested book'"
        : "reserve.parentElement.insertAdjacentHTML('beforeend','<div hidden>Background suggestions</div>')";
    const script = `
      if (${result}) result.hidden=true;
      document.addEventListener('click',e=>{
        if (modal && e.target === reserve) {
          e.stopPropagation();
          setTimeout(()=>{${update}},170);
        }
      },true);`;
    const { page } = await choose(fixture(script));
    try {
      await page.locator('#reserve').click();
      if (result) {
        await expect(page.locator('#result')).toHaveText('Saved 1');
        await sleep(1000);
        await expect(page.locator('#letter')).toBeHidden();
      } else {
        await expect(page.locator('#letter')).toBeVisible({timeout:3000});
        await expect(page.locator('#result')).toBeEmpty();
        await page.locator('#later').click();
        await page.locator('#reserve').click();
        await expect(page.locator('#result')).toHaveText('Saved 1');
      }
      await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    } finally {await page.close()}
  });
}

for (const reply of ['inventory', 'saved'] as const) {
  test('fourth visit distinguishes a confirmation from other feedback — ' + reply, async () => {
    const { page, cdp } = await choose(fixture());
    try {
      await expect.poll(async () => (await hideRules(app)).length).toBe(1);
      for (let visit = 0; visit < 3; visit++) {
        await page.reload();
        await expect.poll(async () => (await ui(cdp)).toast).toContain('Undo');
        await expect(page.locator('#letter')).toBeHidden();
      }
      pages['/reserve'] = fixture(reply === 'saved' ? intercept(1150) :
        intercept().replace('e.stopPropagation();', "e.stopPropagation();setTimeout(()=>result.textContent='3 places left',240);"));
      await page.reload();
      await expect(page.locator('#letter')).toBeHidden();
      await sleep(2600);
      await expect.poll(async () => (await ui(cdp)).toast).toBe('');
      await page.locator('#reserve').focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('#result')).toHaveText(reply === 'saved' ? 'Saved 1' : '3 places left');
      if (reply === 'saved') {
        await sleep(1400);
        expect((await ui(cdp)).toast).toBe('');
        await expect(page.locator('#letter')).toBeHidden();
        await expect(page.locator('#reserve')).toBeFocused();
        await expect(page.locator('#result')).toHaveText('Saved 1');
        expect(await hideRules(app)).toHaveLength(1);
        await expect(page.locator('body')).not.toHaveAttribute('data-fake');
        return;
      }
      await expect.poll(async () => (await ui(cdp)).toast).toContain('Show it again');
      await sleep(650);
      await expect(page.locator('#reserve')).toBeFocused();
      await expect(page.locator('#letter')).toBeHidden();
      expect((await ui(cdp)).toast).toContain('before trying again');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(page.locator('#letter')).toBeVisible();
      await expect.poll(async () => (await ui(cdp)).toast).not.toContain('Show it again');
      expect(await hideRules(app)).toHaveLength(1);
      await expect(page.locator('#later')).toBeFocused();
      await page.keyboard.press('Enter');
      await page.locator('#reserve').click();
      await expect(page.locator('#result')).toHaveText('Saved 1');
      await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    } finally {await page.close()}
  });
}

for (const busy of [false, true]) for (const completed of [false, true]) {
  test('a direct button handler after three visits — ' + (busy ? 'busy then idle, ' : '') +
    (completed ? 'delayed success' : 'silent failure'), async () => {
    const { page, cdp } = await choose(fixture());
    try {
      for (let visit = 0; visit < 3; visit++) {
        await page.reload();
        await expect.poll(async () => (await ui(cdp)).toast).toContain('Undo');
      }
      pages['/reserve'] = fixture(`
        reserve.onclick = () => {
          reserve.dataset.attempts = String(Number(reserve.dataset.attempts || 0) + 1);
          if (${busy}) {
            reserve.setAttribute('aria-busy', 'true');
            reserve.textContent = 'Please wait';
            setTimeout(() => {
              reserve.setAttribute('aria-busy', 'false');
              reserve.textContent = 'Save for later';
            }, 450);
          }
          if (!modal || ${completed}) setTimeout(book, 700);
        };`);
      await page.reload();
      await expect(page.locator('#letter')).toBeHidden();
      await sleep(2600);
      await expect.poll(async () => (await ui(cdp)).toast).toBe('');
      await page.locator('#reserve').click();
      await sleep(2450);
      await expect(page.locator('#reserve')).toHaveAttribute('data-attempts', '1');
      await expect(page.locator('#reserve')).toHaveText('Save for later');
      await expect(page.locator('#reserve')).not.toHaveAttribute('aria-busy','true');
      await expect(page.locator('#letter')).toBeHidden();
      if (completed) {
        await expect(page.locator('#result')).toHaveText('Saved 1');
        expect((await ui(cdp)).toast).toBe('');
      } else {
        await expect(page.locator('#result')).toBeEmpty();
        await expect.poll(async () => (await ui(cdp)).toast).toContain('Show it again');
        await expect(page.locator('#reserve')).toBeFocused();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Enter');
        await expect(page.locator('#letter')).toBeVisible();
        await expect(page.locator('#reserve')).toHaveAttribute('data-attempts','1');
        await page.locator('#later').click();
        await page.locator('#reserve').click();
        await expect(page.locator('#result')).toHaveText('Saved 1');
      }
      await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    } finally { await page.close(); }
  });
}
