// Compare the site's actual task count on successful and guarded returns.
// A changed inventory or a stale receipt must not hide a lost action.
import { expect, test } from '@playwright/test';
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
}

const cases: Scenario[] = [
  ...[
    ['calculation linked to the field', '<output id="answer" for="code">Total €30</output>'],
    ['ordinary paragraph', '<p id="answer">Total €30</p>'],
    ['nested amount', '<div><p id="answer">Total €30</p></div>'],
  ].map(([name, result]) => ({
    name, success: 'Total €21', failure: 'Total €30',
    markup: '<section><label>Voucher <input id="code" value="GIFT"></label><button>Redeem voucher</button>' +
      result + '<p id="availability" role="status">Checking inventory</p></section>',
    handler: `task.onclick=()=>{
      setTimeout(()=>availability.textContent='Updated',200);
      if(!blocked())finish()
    }`,
  })),
  {
    name: 'field beside a wrapped calculation', success: 'Amount €28', failure: 'Amount €35',
    markup: '<section><label>Discount <input id="key"></label><div><button>Apply discount</button>' +
      '<output for="key" id="answer">Amount €35</output><p role="status" id="notice"></p></div></section>',
    handler: "task.onclick=()=>{notice.textContent='Updated';if(!blocked())finish()}",
  },
  ...[false, true].map(keyed => ({
    name: keyed ? 'named row inside a new wrapper' : 'anonymous row inside new wrappers',
    success: 'Seats requested', failure: 'No requests', pointer: true,
    markup: `<section><div ${keyed ? 'id="row"' : ''}><button ${keyed ? 'id="request"' : ''}>Request seats</button></div>
      <output id="answer">No requests</output></section>`,
    handler: `document.onclick=e=>{
      if(!e.target.matches('section button'))return;
      const row=e.target.parentElement, shell=document.createElement('div');
      shell.innerHTML=${keyed ? 'row.outerHTML' : "'<div>'+row.outerHTML+'</div>'"};
      row.replaceWith(shell);
      if(!blocked())finish()
    }`,
  })),
  {
    name: 'plain receipt beside a toolbar', success: 'Reserved', failure: '',
    markup: '<footer><button>Hold seat</button></footer><p id="answer"></p>',
    handler: 'task.onclick=()=>{if(!blocked())finish()}',
  },
  {
    name: 'instructions before the live receipt', success: 'Seat booked', failure: 'Updated',
    markup: '<section><button>Book seat</button><p>Present your pass on arrival.</p>' +
      '<p role="status" id="answer">Checking availability</p></section>',
    handler: "task.onclick=()=>{if(blocked())answer.textContent='Updated';else finish()}",
  },
  ...[
    ['Ticket sent to South hall (AB-52)', 'Ticket not sent to South hall (AB-52)'],
    ['Ticket sent. Reference D529', 'Ticket sent. Reference D529 rejected'],
    ['Ticket sent (RV73)', 'Ticket sent (error-73)'],
    ['Ticket sent. ID 391', 'Ticket sent. Processing failed (391)'],
  ].map(([success, failure]) => ({
    name: success, success, failure,
    markup: '<section><button>Send ticket</button><output id="answer"></output></section>',
    handler: `document.addEventListener('click',e=>{
      if(e.target!==task)return;
      e.stopPropagation(); task.ariaBusy='true';
      setTimeout(()=>{
        task.removeAttribute('aria-busy');
        if(blocked())answer.textContent='${failure}';else finish()
      },1700)
    },true)`,
  })),
];

function fixture(item: Scenario, guard: boolean) {
  return `<!doctype html><style>
    body{overflow:hidden;font:17px/1.5 system-ui;margin:0}
    main{max-width:600px;margin:40px auto}button,input{font:inherit}
    #veil{position:fixed;inset:0;background:#1646;z-index:20}
    #sheet{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);padding:28px;
      background:white;z-index:21;width:400px}
  </style>
  <main><h1>Plan your visit</h1>${item.markup}
    ${'<p>Doors open at six for evening performances.</p>'.repeat(28)}
  </main>
  <div id="veil"></div><aside id="sheet" role="dialog" aria-label="Summer events">
    <h2>Summer events</h2><p>Sign up for our monthly newsletter.</p><button id="later">Later</button>
  </aside>
  <script>
    let active=true, count=0;
    const task=document.querySelector('main button');
    const blocked=()=>active && ${guard};
    const finish=()=>{answer.textContent='${item.success}';document.body.dataset.count=String(++count)};
    later.onclick=()=>{active=false;sheet.remove();veil.remove();document.body.style.overflow=''};
    for(const event of ['keydown','click','input'])addEventListener(event,e=>{
      if(!e.isTrusted)document.body.dataset.fake=event
    },true);
    ${item.handler}
  </script>`;
}

for (const item of cases) {
  test('saved prompt and ' + item.name, async () => {
    pages['/visit'] = fixture(item, false);
    const { page, tabId, cdp } = await open(app, `http://hall.test:${port}/visit`, 1060, 740);
    try {
      await pick(app, tabId);
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await ui(cdp)).toast).toContain('Hidden.');
      for (let i = 0; i < 3; i++) {
        await page.reload();
        await expect.poll(async () => (await ui(cdp)).toast).toContain('Undo');
      }
      const task = page.locator('main button'), body = page.locator('body');
      const result = page.locator('#answer');
      const activate = () => item.pointer ? task.click() : task.press('Enter');
      for (const guarded of [false, true]) {
        pages['/visit'] = fixture(item, guarded);
        await page.reload();
        await expect(page.locator('#sheet')).toBeHidden();
        await sleep(2400);
        expect((await ui(cdp)).toast).toBe('');
        await activate();
        await sleep(2450);
        await expect(page.locator('#sheet')).toBeHidden();
        if (guarded) {
          await expect(body).not.toHaveAttribute('data-count');
          await expect(result).toHaveText(item.failure);
          expect((await ui(cdp)).toast).toContain('Show it again');
          await task.focus();
          await page.keyboard.press('Tab');
          await page.keyboard.press('Enter');
          await expect(page.locator('#later')).toBeFocused();
          await page.keyboard.press('Enter');
          await expect(body).not.toHaveAttribute('data-count');
          await activate();
        } else expect((await ui(cdp)).toast).toBe('');
        await expect(result).toHaveText(item.success);
        await expect(body).toHaveAttribute('data-count', '1');
        await expect(body).not.toHaveAttribute('data-fake');
        expect(await hideRules(app)).toHaveLength(1);
      }
    } finally { await page.close(); }
  });
}
