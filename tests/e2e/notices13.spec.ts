// Recovery notices should leave the action they recommend visible and usable.
import { test, expect } from '@playwright/test';
import { build } from 'esbuild';
import { open, pick, reset10, setup10, ui, type App } from './ui10-helpers.ts';

let app: App, port: number, close: () => Promise<void>;
const url = (name: string) => `http://coast.test:${port}/${name}`;
const journal = `<!doctype html><title>Journal</title><style>
  *{box-sizing:border-box}body{margin:0;font:17px/1.45 system-ui;direction:rtl}
  main{padding:32px}h1,h2,p{margin:0 0 12px}button{font:inherit;min-width:88px;padding:8px}
  #box{position:fixed;inset:auto 12px 18px auto;width:295px;padding:23px;margin:0}
  #box::backdrop{background:#28445088}</style>
  <main><h1>Coastal journal</h1><button>Save article</button>
  ${'<p>A new path from the harbour connects the beach with the lighthouse.</p>'.repeat(20)}</main>
  <aside popover="manual" id="box"><h2>Get trail updates</h2><p>Subscribe by Friday.</p><button id="leave">Later</button></aside>
  <script>box.showPopover();leave.onclick = e => {if (e.isTrusted) box.hidePopover()}</script>`;

test.beforeAll(async () => {
  ({app,port,close} = await setup10('manual', {
    '/journal':journal,
    '/plain':`<!doctype html><title>Article</title><main><h1>News</h1><button style="position:fixed;right:24px;bottom:24px">Save</button></main>`,
  }));
});
test.beforeEach(async () => reset10(app));
test.afterAll(async () => close?.());

for (const width of [420,780]) test('a refusal keeps Later in view and announces a distinct heading at ' + width, async () => {
  const {page,tabId,cdp} = await open(app,url('journal'),width,540);
  try {
    expect((await pick(app,tabId)).ok).toBe(true);
    const box = (await page.locator('#box').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2,box.y + 14);
    await expect.poll(async () => (await ui(cdp)).picker?.text).toContain('Get trail updates”');
    await page.keyboard.press('Enter');
    const notice = page.locator('[data-winnow-toast] [role=status]');
    await expect(notice).toContainText('own close button');
    const later = page.locator('#leave');
    const r = (await later.boundingBox())!, n = (await notice.boundingBox())!;
    expect(n.x+n.width <= r.x || n.y+n.height <= r.y || n.x >= r.x+r.width || n.y >= r.y+r.height).toBe(true);
    await later.click();
    await expect(later).toBeHidden();
  } finally { await page.close(); }
});

test('a long recovery notice remains usable on resize and protects the page action', async () => {
  const {page} = await open(app,url('plain'),780,600);
  try {
    // Exercise the real Toast implementation independently of the popup's input checks.
    const script = await build({stdin:{contents:`
      import {Toast} from './src/content/toast.ts';
      new Toast().action('Winnow hid a pop-up. Check whether your last action worked before trying again.',
        'Show it again', () => document.title = 'Restored', 12000, true);
    `,resolveDir:process.cwd()},bundle:true,write:false,platform:'browser'});
    await page.addScriptTag({content:script.outputFiles[0].text});
    const action = page.getByRole('button',{name:'Show it again'});
    const notice = page.locator('[data-winnow-toast] [role=status]');
    await expect(action).toBeFocused();
    for (const width of [780,300,420]) {
      await page.setViewportSize({width,height:540});
      await expect.poll(async () => {
        const n = (await notice.boundingBox())!, a = (await action.boundingBox())!;
        const save = (await page.getByRole('button',{name:'Save'}).boundingBox())!;
        return n.x >= 0 && n.y >= 0 && n.x+n.width <= width && n.y+n.height <= 540 &&
          a.x >= n.x && a.x+a.width <= n.x+n.width && a.y+a.height <= n.y+n.height &&
          (n.y+n.height <= save.y || n.x+n.width <= save.x);
      }).toBe(true);
    }
    await page.keyboard.press('Enter');
    await expect(page).toHaveTitle('Restored');
  } finally { await page.close(); }
});

for (const layout of ['long document','web component','focus after insertion']) {
  test('the recovery button does not cover a page action — ' + layout, async () => {
    const {page} = await open(app,url('plain'),780,600);
    try {
      await page.evaluate(kind => {
        document.body.replaceChildren();
        if (kind === 'long document') document.body.innerHTML =
          '<p><a href="/article">Local news</a></p>'.repeat(350);
        const panel = document.createElement('div');
        document.body.append(panel);
        const parent = kind === 'web component' ? panel.attachShadow({mode:'open'}) : panel;
        const action = document.createElement('button');
        action.textContent = 'Save article';
        action.style.cssText = 'position:fixed;right:24px;bottom:24px;width:130px;height:50px';
        action.onclick = e => { if(e.isTrusted) action.textContent = 'Saved'; };
        if (kind !== 'focus after insertion') parent.append(action);
        else document.addEventListener('show-action', () => {
          parent.append(action);
          action.focus();
        }, {once:true});
      },layout);
      const script = await build({stdin:{contents:`
        import {Toast} from './src/content/toast.ts';
        new Toast().action('Winnow hid a pop-up. Check whether your last action worked before trying again.',
          'Show it again', () => document.title = 'Restored', 12000, false);
      `,resolveDir:process.cwd()},bundle:true,write:false,platform:'browser'});
      await page.addScriptTag({content:script.outputFiles[0].text});
      if (layout === 'focus after insertion') {
        await page.evaluate(() => document.dispatchEvent(new Event('show-action')));
      }
      const save = page.getByRole('button',{name:'Save article'});
      const undo = page.getByRole('button',{name:'Show it again'});
      const notice = page.locator('[data-winnow-toast] [role=status]');
      await expect(undo).toBeVisible();
      if (layout === 'focus after insertion') await expect(save).toBeFocused();
      const n = (await notice.boundingBox())!, a = (await save.boundingBox())!;
      expect(n.y+n.height <= a.y || n.x+n.width <= a.x).toBe(true);
      await save.click();
      await expect(save.page().getByRole('button',{name:'Saved'})).toBeVisible();
      await undo.click();
      await expect(page).toHaveTitle('Restored');
    } finally { await page.close(); }
  });
}

test('recovery notice leaves both fixed toolbars accessible on a narrow page', async () => {
  const {page} = await open(app,url('plain'),320,700);
  try {
    await page.evaluate(() => {
      document.body.innerHTML = `<style>
        header,footer{position:fixed;inset-inline:0;display:flex;justify-content:space-between;padding:14px}
        header{top:0}footer{bottom:0}button{font:16px system-ui;padding:10px}
        output{position:fixed;top:88px;right:16px}
      </style><header><button>Previous</button><button>Next</button></header>
      <output>Reserved</output><footer><button>Hold sailing</button><button>Help</button></footer>`;
    });
    const script = await build({stdin:{contents:`
      import {Toast} from './src/content/toast.ts';
      new Toast().action('Winnow hid a pop-up. Check whether your last action worked before trying again.',
        'Show it again', () => document.title = 'Restored', 12000, false);
    `,resolveDir:process.cwd()},bundle:true,write:false,platform:'browser'});
    await page.addScriptTag({content:script.outputFiles[0].text});
    const notice = page.locator('[data-winnow-toast] [role=status]');
    await expect(notice).toBeVisible();
    for (const width of [320, 380, 300]) {
      await page.setViewportSize({width,height:700});
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      for (const button of [null, 'Previous', 'Hold sailing']) {
        if (button) await page.getByRole('button',{name:button}).focus();
        const overlaps = await notice.evaluate((el) => {
          const n = el.getBoundingClientRect();
          return [...document.querySelectorAll('button, output')].filter(item => {
            const r = item.getBoundingClientRect();
            return n.left < r.right && n.top < r.bottom && n.right > r.left && n.bottom > r.top;
          }).map(item => item.textContent);
        });
        expect(overlaps).toEqual([]);
      }
    }
    await page.getByRole('button',{name:'Show it again'}).click();
    await expect(page).toHaveTitle('Restored');
  } finally { await page.close(); }
});
