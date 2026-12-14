// Exercise the same saved rule with a working site and with a guard that
// still considers the prompt open. Count attempts separately from receipts.
import { expect, test, type Page } from '@playwright/test';
import { hideRules, open, pick, reset10, setup10, sleep, ui, type App } from './ui10-helpers.ts';

const pages: Record<string, string> = {};
let app: App, port: number, close: () => Promise<void>;
test.beforeAll(async () => { ({ app, port, close } = await setup10('manual', pages)); });
test.afterAll(async () => close?.());
test.beforeEach(() => reset10(app));

interface Scenario {
  name: string;
  markup: string;
  handler: string;
  success: string;
  failure: string;
  pointer?: boolean;
  mobile?: boolean;
}

const scenarios: Scenario[] = [
  ...[
    ['bold total', '<strong id="answer">Amount due €25</strong>'],
    ['replaced emphasis', '<div id="answer"><strong>Amount due €25</strong></div>'],
    ['inline formatting', '<span id="answer">Amount due <em>€25</em></span>'],
  ].map(([name, amount]) => ({
    name, success: 'Amount due €20', failure: 'Amount due €25',
    markup: `<section><label>Member code <input></label><button id="task">Apply offer</button>
      ${amount}<p id="stock">Checking availability</p></section>`,
    handler: `task.onclick=()=>{
      setTimeout(()=>stock.textContent='6 places left',250);
      if(!blocked())finish()
    }`,
  })),
  ...[
    ['labelled group', '<div role="group" aria-label="Bookings"></div>'],
    ['section', '<section></section>'],
  ].map(([name, wrapper]) => ({
    name: 'row redrawn in a ' + name, success: 'Seats held', failure: 'No seats held', pointer: true,
    markup: '<article><div id="row"><button id="task">Hold seats</button></div>' +
      '<output id="answer">No seats held</output></article>',
    handler: `document.addEventListener('click',e=>{
      if(e.target.id!=='task')return;
      const old=e.target.parentElement;
      const shell=document.createElement('template');
      shell.innerHTML='${wrapper}';
      const group=shell.content.firstElementChild;
      group.append(old.cloneNode(true));
      old.replaceWith(group);
      if(!blocked())finish()
    })`,
  })),
  {
    name: 'anonymous replacement beside a regrouped existing row', pointer: true,
    success: 'Seats held', failure: 'No seats held',
    markup: '<article><div><button>Hold seats</button></div><div><button data-task>Hold seats</button></div>' +
      '<output id="answer">No seats held</output></article>',
    handler: `document.addEventListener('click',e=>{
      if(!e.target.matches('[data-task]'))return;
      const row=e.target.parentElement, other=row.previousElementSibling;
      if(other){
        const wrapper=document.createElement('div');
        wrapper.setAttribute('role','group');
        const next=wrapper.cloneNode();
        other.replaceWith(wrapper);
        wrapper.append(other);
        next.append(row.cloneNode(true));
        row.replaceWith(next);
      }
      if(!blocked())finish()
    })`,
  },
  ...[
    ['Send pass', 'Pass sent to North gate · Q8', 'Pass sent to North gate · error-8'],
    ['Send pass', 'Your pass has been sent.', 'Your pass has not been sent.'],
    ['Reserve seats', 'Your seats have been reserved • TR-82', 'Your tickets have been reserved • TR-82'],
  ].map(([label, success, failure]) => ({
    name: success, success, failure,
    markup: `<section><button id="task">${label}</button><output id="answer"></output></section>`,
    handler: `document.addEventListener('click',e=>{
      if(e.target!==task)return;
      e.stopPropagation();
      task.ariaBusy='true';
      setTimeout(()=>{
        task.removeAttribute('aria-busy');
        if(blocked())answer.textContent='${failure}';else finish()
      },900)
    },true)`,
  })),
  ...[
    ['div', 0], ['strong', 0], ['div', 980],
  ].map(([tag, delay]) => ({
    name: `${tag} receipt after ${delay} ms`, success: 'Booked', failure: '', mobile: true,
    markup: `<footer><button>Help</button><button id="task">Book tour</button></footer>
      <${tag} id="answer"></${tag}>`,
    handler: `task.onclick=()=>{if(!blocked())setTimeout(finish,${delay})}`,
  })),
];

function fixture(item: Scenario, guard: boolean) {
  return `<!doctype html><html lang="en"><style>
    *{box-sizing:border-box}body{overflow:hidden;font:17px/1.5 system-ui;margin:0}
    main{max-width:600px;margin:40px auto}button,input{font:inherit}
    footer{position:fixed;inset:auto 0 0;display:flex;justify-content:space-between;padding:16px;background:white}
    footer + #answer{position:fixed;left:18px;top:88px;background:ivory}
    #veil{position:fixed;inset:0;background:#1646;z-index:20}
    #sheet{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);padding:24px;
      background:white;z-index:21;width:min(420px,90vw)}
  </style>
  <main><h1>Plan a tour</h1>${item.markup}
    ${'<p>The museum offers guided visits throughout the year.</p>'.repeat(30)}
  </main>
  <div id="veil"></div><aside id="sheet" role="dialog" aria-label="Museum newsletter">
    <h2>Museum newsletter</h2><p>Receive monthly updates about upcoming events.</p><button id="later">Later</button>
  </aside>
  <script>
    let active=true,count=0,attempts=0;
    const blocked=()=>active && ${guard};
    const finish=()=>{answer.textContent='${item.success}';document.body.dataset.count=String(++count)};
    later.onclick=()=>{active=false;sheet.remove();veil.remove();document.body.style.overflow=''};
    for(const event of ['keydown','click','beforeinput','input'])addEventListener(event,e=>{
      if(!e.isTrusted)document.body.dataset.fake=event;
      if(e.type==='click' && e.target.matches('#task,article button'))document.body.dataset.attempts=String(++attempts)
    },true);
    ${item.handler}
  </script></html>`;
}

// Start an empty receipt under the existing notice, whatever its position.
// When the receipt fills, the notice must move without taking keyboard focus.
async function checkPlacement(page: Page) {
  const notice = page.locator('[data-winnow-toast] [role=status]');
  await expect(notice).toContainText('Page not working?');
  await page.keyboard.press('PageDown');
  await sleep(400);
  await page.keyboard.press('Control+Home');
  await sleep(350);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const task = page.locator('#task');
  await expect(task).toBeFocused();
  const bounds = (await notice.boundingBox())!;
  const answer = page.locator('#answer');
  await answer.evaluate((el, box) => {
    el.style.left = box.x + 12 + 'px';
    el.style.top = box.y + 10 + 'px';
  }, bounds);
  await page.keyboard.press('Enter');
  await expect(answer).toHaveText('Booked');
  const clear = () => notice.evaluate(el => {
    const n = el.getBoundingClientRect();
    if (n.left < 0 || n.top < 0 || n.right > innerWidth || n.bottom > innerHeight) return false;
    for (const item of document.querySelectorAll('main button,#answer')) {
      const r = item.getBoundingClientRect();
      if (n.left < r.right && n.right > r.left && n.top < r.bottom && n.bottom > r.top) return false;
      if (document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) !== item) return false;
    }
    return true;
  });
  await expect.poll(clear, { timeout: 1500 }).toBe(true);
  await sleep(2250);
  await expect(notice).toContainText('Undo');
  expect(await clear()).toBe(true);
  await expect(task).toBeFocused();
  await expect(page.locator('body')).toHaveAttribute('data-count', '1');
  await expect(page.locator('body')).toHaveAttribute('data-attempts', '1');
  await expect(page.locator('body')).not.toHaveAttribute('data-fake');
}

for (const item of scenarios) {
  test('saved prompt with ' + item.name, async () => {
    pages['/tours'] = fixture(item, false);
    const { page, tabId, cdp } = await open(app, `http://museum.test:${port}/tours`, 1060, 740);
    try {
      await pick(app, tabId);
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await ui(cdp)).toast).toContain('Hidden.');
      if (item.mobile) await page.setViewportSize({ width: 320, height: 555 });
      for (let visit = 1; visit <= 3; visit++) {
        await page.reload();
        await expect.poll(async () => (await ui(cdp)).toast).toContain('Undo');
        if (item.mobile && visit === 1) await checkPlacement(page);
      }
      const task = page.locator('#task,[data-task]'), body = page.locator('body'), answer = page.locator('#answer');
      const activate = () => item.pointer ? task.click() : task.press('Enter');
      for (const guarded of [false, true]) {
        pages['/tours'] = fixture(item, guarded);
        await page.reload();
        await expect(page.locator('#sheet')).toBeHidden();
        await sleep(2400);
        expect((await ui(cdp)).toast).toBe('');
        await activate();
        await sleep(2450);
        await expect(page.locator('#sheet')).toBeHidden();
        await expect(body).toHaveAttribute('data-attempts', '1');
        if (guarded) {
          await expect(body).not.toHaveAttribute('data-count');
          await expect(answer).toHaveText(item.failure);
          expect((await ui(cdp)).toast).toContain('Show it again');
          await task.focus();
          await page.keyboard.press('Tab');
          await page.keyboard.press('Enter');
          await expect(page.locator('#later')).toBeFocused();
          await page.keyboard.press('Enter');
          await expect(page.locator('#sheet')).toHaveCount(0);
          await expect(body).not.toHaveAttribute('data-count');
          await expect(body).toHaveAttribute('data-attempts', '1');
          await activate();
        } else expect((await ui(cdp)).toast).toBe('');
        await expect(answer).toHaveText(item.success);
        await expect(body).toHaveAttribute('data-count', '1');
        await expect(body).toHaveAttribute('data-attempts', guarded ? '2' : '1');
        await expect(body).not.toHaveAttribute('data-fake');
        expect(await hideRules(app)).toHaveLength(1);
      }
    } finally { await page.close(); }
  });
}
