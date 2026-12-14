// The site's own counters distinguish updates from actual completions.
// Each guarded visit must stay at zero until a deliberate second attempt.
import { expect, test } from '@playwright/test';
import { hideRules, open, pick, reset10, setup10, sleep, ui, type App } from './ui10-helpers.ts';

const pages: Record<string, string> = {};
let app: App, port: number, close: () => Promise<void>;
test.beforeAll(async () => { ({ app, port, close } = await setup10('manual', pages)); });
test.afterAll(async () => close?.());
test.beforeEach(() => reset10(app));

interface Case {
  name: string;
  action: string;
  initial: string;
  success: string;
  blocked: string;
  pointer?: boolean;
  redraw?: boolean;
  linked?: boolean;
  capture?: boolean;
  live?: boolean;
}

const cases: Case[] = [
  {
    name: 'numbered reservation beside a changing live region', action: 'Reserve desk', live: true,
    initial: 'Open desks', success: 'Desk 17 reserved • Mon 11:15', blocked: 'Open desks',
  },
  {
    name: 'quantity and price versus different merchandise', action: 'Add a badge', pointer: true,
    initial: '1 badge — €4', success: '2 badges — €8', blocked: '2 maps — €8',
  },
  {
    name: 'price change without a quantity change', action: 'Remove entry', pointer: true,
    initial: '3 entries $30', success: '2 entries $20', blocked: '3 entries $27',
  },
  {
    name: 'delayed selection after replacing the button', action: 'Select this departure', redraw: true,
    initial: 'Choose a time', success: 'Sunday 13:40 chosen', blocked: 'Language selected',
  },
  {
    name: 'acknowledgement for the wrong object', action: 'Send invoice',
    initial: 'Ready', success: 'Invoice received – F85', blocked: 'Payment received – F85',
  },
  {
    name: 'negative reply after a redraw', action: 'Print pass', redraw: true,
    initial: 'Ready', success: 'Pass 26 printed', blocked: 'Pass 26 not printed',
  },
  {
    name: 'stale explicit result outranks a matching neighbour', action: 'Reserve desk', linked: true,
    initial: 'Empty', success: 'Desk 17 reserved', blocked: 'Empty',
  },
  {
    name: 'intercepted request and vague acknowledgement', action: 'Save plan', capture: true, live: true,
    initial: 'Draft', success: 'Plan saved', blocked: 'Updated',
  },
];

function fixture(item: Case, guard: boolean) {
  const button = `<button id="doIt">${item.action}</button>`;
  return `<!doctype html><html lang="en"><style>
    *{box-sizing:border-box}body{margin:0;overflow:hidden;font:16px/1.5 system-ui}
    main{max-width:610px;margin:36px auto;padding:12px}button{font:inherit}
    #summary{display:block;width:fit-content;background:#efd}
    #glass{position:fixed;inset:0;background:#1246;z-index:20}
    #invite{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);
      padding:22px;background:white;z-index:21;width:min(380px,90vw)}
  </style><main><h1>Conference planner</h1>
    ${item.redraw ? `<div role="group" aria-label="Planner"><span>${button}</span></div>` :
      `<section aria-label="Planner">${button}</section>`}
    <div id="summary"><em id="line">${item.initial}</em></div>
    ${item.linked ? '<aside><output for="doIt" id="total">Empty</output></aside>' : ''}
    <div ${item.live ? 'role="status"' : ''} id="news">Event updates</div>
    ${'<p>Talks run throughout the afternoon in the central hall.</p>'.repeat(25)}
  </main>
  <div id="glass"></div><aside id="invite" role="dialog" aria-label="Conference digest">
    <h2>Conference digest</h2><p>Join the mailing list for session news.</p><button id="later">Later</button>
  </aside>
  <script>
    const log=document.body.dataset;
    let active=true, attempts=0, count=0;
    log.attempts=log.count='0';
    later.onclick=()=>{active=false;invite.remove();glass.remove();document.body.style.overflow=''};
    for(const kind of ['keydown','click','beforeinput','input'])addEventListener(kind,e=>{
      if(!e.isTrusted)log.fake=kind
    },true);
    document.addEventListener('click',e=>{
      if(e.target.id!=='doIt')return;
      if(${!!item.capture})e.stopPropagation();
      log.attempts=String(++attempts);
      const blocked=active && ${guard};
      if(${!!item.redraw})e.target.replaceWith(e.target.cloneNode(true));
      setTimeout(()=>news.textContent='Updated',130);
      setTimeout(()=>{
        const result=blocked?'${item.blocked}':'${item.success}';
        line.textContent=${!!item.linked}?'Desk 22 reserved':result;
        if(${!!item.linked})document.getElementById('total').textContent=result;
        if(!blocked)log.count=String(++count)
      },${item.redraw ? 850 : 230})
    },${!!item.capture});
  </script></html>`;
}

for (const item of cases) test('saved action with ' + item.name, async () => {
  pages['/plan'] = fixture(item, false);
  const { page, tabId, cdp } = await open(app, `http://conference.test:${port}/plan`, 1060, 740);
  const task = page.locator('#doIt'), body = page.locator('body');
  const result = page.locator(item.linked ? '#total' : '#line');
  const activate = () => item.pointer ? task.click() : task.press('Enter');
  const counts = async (attempts: number, completed: number) => {
    await expect(body).toHaveAttribute('data-attempts', String(attempts));
    await expect(body).toHaveAttribute('data-count', String(completed));
    await expect(body).not.toHaveAttribute('data-fake');
  };
  try {
    await pick(app, tabId);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await ui(cdp)).toast).toContain('Hidden.');
    for (let visit = 1; visit <= 3; visit++) {
      await page.reload();
      await expect.poll(async () => (await ui(cdp)).toast).toContain('Undo');
      if (visit === 1 && item.redraw) {
        const notice = page.locator('[data-winnow-toast] [role=status]');
        await expect(notice).toContainText('Page not working?');
        const box = (await notice.boundingBox())!;
        await page.locator('#summary').evaluate((el, box) => {
          el.style.cssText = 'position:fixed;left:' + (box.x + 8) + 'px;top:' + (box.y + 8) + 'px';
        }, box);
        await activate();
        await expect(result).toHaveText(item.success);
        await sleep(2300);
        await expect(notice).toContainText('Undo');
        expect(await notice.evaluate(el => {
          const r = document.querySelector('#summary')!.getBoundingClientRect(), n = el.getBoundingClientRect();
          return n.left >= r.right || n.right <= r.left || n.top >= r.bottom || n.bottom <= r.top;
        })).toBe(true);
        await counts(1, 1);
      }
    }
    for (const guard of [false, true]) {
      pages['/plan'] = fixture(item, guard);
      await page.reload();
      await expect(page.locator('#invite')).toBeHidden();
      await sleep(2400);
      expect((await ui(cdp)).toast).toBe('');
      await activate();
      await sleep(2500);
      await expect(page.locator('#invite')).toBeHidden();
      await expect(page.locator('#news')).toHaveText('Updated');
      await expect(result).toHaveText(guard ? item.blocked : item.success);
      await counts(1, guard ? 0 : 1);
      if (!item.redraw) await expect(task).toBeFocused();
      if (!guard) {
        expect((await ui(cdp)).toast).toBe('');
      } else {
        expect((await ui(cdp)).toast).toContain('Show it again');
        if (item.redraw) await task.focus();
        await page.keyboard.press('Tab');
        await expect(page.getByRole('button', { name: 'Show it again' })).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.locator('#later')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.locator('#invite')).toHaveCount(0);
        await counts(1, 0);
        await activate();
        await expect(result).toHaveText(item.success);
        await counts(2, 1);
      }
      expect(await hideRules(app)).toHaveLength(1);
    }
  } finally { await page.close(); }
});

// A screenshot at a fixed elapsed time can still include the notice on
// slow machines. Observe both states on the same visit and the same receipt.
test('reservation remains readable after the saved-hide notice expires', async () => {
  const item: Case = {
    name: 'seat', action: 'Reserve seat', initial: 'Places remaining',
    success: 'Seat R17 reserved', blocked: 'Unavailable',
  };
  pages['/seats'] = fixture(item, false);
  const { page, tabId, cdp } = await open(app, `http://conference.test:${port}/seats`, 960, 780);
  try {
    await pick(app, tabId);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await ui(cdp)).toast).toContain('Hidden.');
    for (const width of [416, 960]) {
      await page.setViewportSize({ width, height: 780 });
      await page.reload();
      const notice = page.locator('[data-winnow-toast] [role=status]');
      await expect(notice).toContainText('Page not working?');
      await expect(notice).toBeVisible();
      await page.keyboard.press('Tab');
      const reserve = page.getByRole('button', { name: 'Reserve seat' });
      await expect(reserve).toBeFocused();
      await page.keyboard.press('Enter');
      const receipt = page.locator('#line');
      const check = async () => {
        await expect(receipt).toHaveText(item.success);
        await expect(receipt).toBeInViewport({ ratio: 1 });
        expect(await receipt.evaluate(el => {
          const r = el.getBoundingClientRect();
          return [r.left + 2, r.left + r.width / 2, r.right - 2].every(x =>
            el.contains(document.elementFromPoint(x, r.top + r.height / 2)));
        })).toBe(true);
        await expect(page.locator('body')).toHaveAttribute('data-count', '1');
        await expect(page.locator('body')).toHaveAttribute('data-attempts', '1');
        await expect(page.locator('#invite')).toBeHidden();
        await expect(reserve).toBeFocused();
      };
      await check();
      await expect(notice).toContainText('Undo');
      await expect(notice).toBeHidden({ timeout: 20_000 });
      expect((await ui(cdp)).toast).toBe('');
      await check();
    }
  } finally { await page.close(); }
});
