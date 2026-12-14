// A frame can become a form without a change to its position, size or Close button.
import { test, expect, type Page } from '@playwright/test';
import { hideRules, msg, open, pick, reset10, setup10, ui, type App } from './ui10-helpers.ts';

let app: App, port: number, close: () => Promise<void>;
const url = (name: string) => `http://assembly.test:${port}/${name}`;
const frame = 'http://events.test:{{PORT}}/';
function pageFor(route = 'player', title = 'Highlights player', delay = 0) {
  const box = `<aside id="dock"><iframe width="320" height="180" id="widget" title="${title}"
    src="${frame}${route}"></iframe><button id="quit" aria-label="Close">×</button></aside>`;
  return `<!doctype html><title>Town hall</title><style>
    aside{position:fixed;right:16px;bottom:16px;width:320px;background:#254c60}
    iframe{display:block;border:none}#quit{position:absolute;right:2px;top:2px}main{font:18px system-ui}
    </style><main><h1>Town hall meeting</h1><p>Watch highlights, then join the discussion with the architect.
    Questions will be answered after the meeting.</p><button id="ask">Ask a question</button></main>
    <script>
    addEventListener('message', event => {
      const child = document.getElementById('widget');
      if (event.origin !== 'http://events.test:{{PORT}}' || event.source !== child?.contentWindow) return;
      if (event.data?.formProbe) window.formProbe = event.data.formProbe;
    });
    const add = () => document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(box)});
    ${delay ? 'setTimeout(add,' + delay + ')' : 'add()'};
    ask.onclick = event => {
      if (!event.isTrusted) return;
      const mode = location.hash;
      if (mode === '#internal') return widget.contentWindow.postMessage('join', '${frame}'.slice(0, -1));
      if (mode === '#new') widget.replaceWith(widget.cloneNode(false));
      if (mode !== '#src') widget.title = 'Ask a question';
      widget.src = '${frame}join';
    };
    </script>`;
}

test.beforeAll(async () => {
  ({ app, port, close } = await setup10('manual', {
    '/meeting': pageFor(), '/late': pageFor('player', 'Highlights player', 600),
    '/questions': pageFor('join', 'Ask a question'), '/new-route': pageFor('join'),
    '/new-title': pageFor('player', 'Ask a question'),
    '/token': pageFor('player?session=first'), '/renew': pageFor('player?session=second'),
    '/opaque': pageFor('player/93e468f501'), '/player/93e468f501': '<h3>Highlights player</h3>',
    '/inline': pageFor().replace('<aside id=', "<aside style='display:block!important' id="),
    '/player': `<body style="background:#def"><h3>Highlights player</h3><button>Play</button>
      <script>addEventListener('message', e => { if (e.data === 'join') location.href='/join'; })</script>`,
    '/join': `<body style="background:#def"><h3>Ask the architect</h3><label>Question <input id="q"></label>
      <p><button id="preview">Preview</button></p><output></output>
      <script>
        const report = formProbe => parent.postMessage({formProbe}, 'http://assembly.test:{{PORT}}');
        requestAnimationFrame(() => {
          const b=q.getBoundingClientRect();
          if (b.width && b.height && document.body.getClientRects().length && q.labels[0]?.textContent.trim()==='Question')
            report({x:b.left+b.width/2, y:b.top+b.height/2});
        });
        q.onpointerenter=e=>{if(e.isTrusted)report('over')};
        q.onfocus=()=>report('input');
        preview.onfocus=()=>report('preview');
        preview.onclick=e=>{
          if (!e.isTrusted) return;
          const out=document.querySelector('output');
          out.textContent=q.value;
          if (document.activeElement === preview && out.getClientRects().length) report({text:out.textContent});
        };
      </script>`,
  }));
});
test.afterAll(async () => close?.());
test.beforeEach(async () => reset10(app));

async function choosePlayer(path = 'meeting') {
  const { page, tabId, cdp } = await open(app, url(path), 1120, 770);
  expect((await pick(app, tabId)).ok).toBe(true);
  await page.mouse.move(940, 665);
  await expect.poll(async () => (await ui(cdp)).picker?.label).toContain('Floating player');
  await page.mouse.click(940, 665);
  await expect(page.locator('#dock')).toBeHidden();
  await expect.poll(() => hideRules(app)).toMatchObject([{ player: true }]);
  return page;
}

// Replacing a cross-origin iframe and navigating its clone in one task
// can detach Playwright's frame handle even while the child is interactive.
// Target the displayed field through the parent and require a trusted
// preview in that child. Do not retry the click or submit the form by script.
async function previewReplacement(page: Page) {
  const probe = () => page.evaluate(() => (window as Window & {formProbe?: unknown}).formProbe);
  await expect(page.locator('#dock')).not.toHaveAttribute('data-winnow', 'hide');
  const widget = page.locator('#widget');
  await expect(widget).toBeVisible();
  await expect.poll(probe).toMatchObject({x:expect.any(Number), y:expect.any(Number)});
  const point = await probe() as {x:number; y:number};
  const box = (await widget.boundingBox())!;
  const x = box.x + point.x, y = box.y + point.y;
  // The first animation frame can precede the compositor's hit-test
  // update. Only hover until the field itself receives the pointer.
  await expect.poll(async () => {
    if (await probe() !== 'over') {
      await page.mouse.move(box.x - 10, y);
      await page.mouse.move(x, y);
    }
    return probe();
  }).toBe('over');
  await page.mouse.click(x, y);
  await expect.poll(probe).toBe('input');
  await page.keyboard.type('Opening hours?');
  await page.keyboard.press('Tab');
  await expect.poll(probe).toBe('preview');
  await page.keyboard.press('Enter');
  await expect.poll(probe).toEqual({text:'Opening hours?'});
}

async function preview(page: Page) {
  const child = page.frameLocator('#widget');
  const input = child.getByLabel('Question');
  await expect(page.locator('#dock')).toBeVisible({timeout:5000});
  await expect.poll(async () => ({
    mark:await page.locator('#dock').getAttribute('data-winnow'),
    outer:await page.locator('#widget').isVisible(),
    input:await input.isVisible().catch(() => false),
    body:await child.locator('body').evaluate(b => b.getClientRects().length).catch(() => 0),
  })).toEqual({mark:null,outer:true,input:true,body:1});
  await input.click();
  await expect(input).toBeFocused();
  await page.keyboard.type('Opening hours?');
  await page.keyboard.press('Tab');
  await expect(child.getByRole('button', {name:'Preview'})).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(child.locator('output')).toHaveText('Opening hours?');
}

for (const mode of ['same', 'new', 'src', 'internal']) {
  test('picked, saved and delayed players give way to questions — ' + mode, async () => {
    const page = await choosePlayer('meeting#' + mode);
    try {
      for (const path of ['', 'meeting', 'late']) {
        if (path === 'meeting') await page.reload();
        else if (path) await page.goto(url(path + '#' + mode));
        await expect(page.locator('#dock'), path || 'fresh pick').toHaveAttribute('data-winnow', 'hide', {timeout:4000});
        await expect(page.frameLocator('#widget').locator('h3')).toHaveText('Highlights player');
        await page.getByRole('button', {name:'Ask a question'}).click();
        if (mode === 'new') await previewReplacement(page);
        else await preview(page);
      }
    } finally { await page.close(); }
  });
}

test('reuse on a fresh visit rejects an unrelated title or destination', async () => {
  const page = await choosePlayer();
  try {
    for (const path of ['questions', 'new-route', 'new-title']) {
      await page.goto(url(path));
      await page.waitForTimeout(550);
      await expect(page.locator('#dock')).toBeVisible();
      if (path !== 'new-title') await preview(page);
    }
  } finally { await page.close(); }
});

test('an older player rule without a media fingerprint fails open', async () => {
  const page = await choosePlayer();
  try {
    await app.sw.evaluate(async () => {
      const {userRules} = await chrome.storage.local.get('userRules');
      userRules[0].shape = userRules[0].shape.split('|').slice(0,4).join('|');
      await chrome.storage.local.set({userRules});
    });
    await page.reload();
    await page.waitForTimeout(600);
    await expect(page.locator('#dock')).toBeVisible();
  } finally { await page.close(); }
});

test('a renewed session does not change the player fingerprint', async () => {
  const page = await choosePlayer('token');
  try {
    expect(JSON.stringify(await hideRules(app))).not.toContain('session=');
    await page.goto(url('renew'));
    await expect(page.locator('#dock')).toHaveAttribute('data-winnow', 'hide');
  } finally { await page.close(); }
});

test('unknown player routes stay local to this visit and Undo still works', async () => {
  const { page, tabId } = await open(app, url('opaque'), 1120, 770);
  try {
    expect((await pick(app,tabId)).ok).toBe(true);
    await page.mouse.move(940,665);
    await page.mouse.click(940,665);
    const status = page.locator('[data-winnow-toast] [role=status]');
    await expect(status).toContainText('Hidden for this visit');
    await expect(page.locator('#dock')).toBeHidden();
    expect(await hideRules(app)).toEqual([]);
    await status.getByRole('button', {name:'Undo'}).click();
    await expect(page.locator('#dock')).toBeVisible();
    await page.reload();
    await expect(page.locator('#dock')).toBeVisible();
  } finally { await page.close(); }
});

test('a hidden player cannot intercept clicks or receive keyboard focus', async () => {
  const page = await choosePlayer();
  try {
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      const next = document.createElement('button');
      next.textContent = 'Next story';
      next.style.cssText = 'position:fixed;right:100px;bottom:100px';
      next.onclick = e => { if (e.isTrusted) next.textContent = 'Moving on'; };
      document.querySelector<HTMLElement>('#dock')!.style.zIndex = '90';
      document.body.append(next);
    });
    const next = page.getByRole('button',{name:'Next story'});
    await page.locator('#ask').focus();
    await page.keyboard.press('Tab');
    await expect(next).toBeFocused();
    await next.click();
    await expect(page.getByRole('button',{name:'Moving on'})).toBeVisible();
  } finally { await page.close(); }
});

test('reviewing a player with inline display overrides keeps its replacement guard', async () => {
  const { page, tabId } = await open(app,url('inline'),1120,770);
  try {
    expect((await pick(app,tabId)).ok).toBe(true);
    await page.mouse.move(940,665);
    await page.mouse.click(940,665);
    const dock = page.locator('#dock');
    await expect(dock).toBeHidden();
    await expect.poll(() => hideRules(app)).toMatchObject([{player:true}]);
    await msg(app,tabId,{type:'reveal',on:true});
    await expect(dock).toBeVisible();
    await page.locator('#ask').click();
    await preview(page);
    await msg(app,tabId,{type:'reveal',on:false});
    await expect(dock).toBeVisible();
  } finally { await page.close(); }
});

// A player can decide what to draw from the size it observes at startup.
// A zero-sized document can stay blank after an internal navigation.
test('a hidden cross-origin player keeps its viewport but cannot take focus', async () => {
  const page = await choosePlayer('meeting#internal');
  try {
    const dock = page.locator('#dock');
    await expect(dock).toBeHidden();
    await expect(dock).toHaveAttribute('inert', '');
    const child = page.frameLocator('#widget').locator('body');
    expect(await child.evaluate(el => el.getClientRects().length)).toBe(1);
    await page.getByRole('button', { name:'Ask a question' }).click();
    await preview(page);
    await expect(dock).not.toHaveAttribute('inert', '');
  } finally { await page.close(); }
});
