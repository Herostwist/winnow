// Same task twice after introductory pop-up notices have run out. Only the
// site knows whether it accepted the request. Never retry a completed action.
import { expect, test } from '@playwright/test';
import { hideRules, open, pick, reset10, setup10, sleep, ui, type App } from './ui10-helpers.ts';

const pages: Record<string, string> = {};
let app: App, port: number, close: () => Promise<void>;
test.beforeAll(async () => { ({ app, port, close } = await setup10('manual', pages)); });
test.afterAll(async () => close?.());
test.beforeEach(() => reset10(app));

interface Case {
  name: string;
  markup: string;
  behavior: string;
  expected: string;
  whenBlocked: string;
  pointer?: boolean;
}

const controls: Case[] = [
  ...['for', 'aria-controls'].map(attr => ({
    name: 'explicit ' + attr + ' result in a separate summary panel',
    expected: 'Amount due €12', whenBlocked: 'Amount due €16',
    markup: '<fieldset><button id="task" ' + (attr === 'aria-controls' ? 'aria-controls="total"' : '') +
      '>Apply voucher</button><span role="status" id="stock">Checking stock</span></fieldset>' +
      '<aside><output id="total" ' + (attr === 'for' ? 'for="task"' : '') + '>Amount due €16</output></aside>',
    behavior: `task.onclick=()=>{
      setTimeout(()=>stock.textContent='5 available',180);
      if(!blocked())finish()
    }`,
  })),
  ...[true, false].map(pointer => ({
    name: 'focus redirected outside the task by ' + (pointer ? 'pointer' : 'keyboard'),
    expected: 'Reservation completed', whenBlocked: 'No reservation',
    markup: '<a id="start" href="#start">Back to overview</a><button id="task">Reserve trip</button>' +
      '<output for="task">No reservation</output>',
    pointer,
    behavior: `task.onclick=()=>{
      if(!blocked())finish();
      setTimeout(()=>document.getElementById('start').focus(),90)
    }`,
  })),
  {
    name: 'associated result outside the price controls',
    expected: 'Amount due €12', whenBlocked: 'Amount due €16',
    markup: '<div><button id="task">Apply voucher</button><span role="status" id="stock">Checking stock</span></div>' +
      '<output for="task">Amount due €16</output>',
    behavior: `task.onclick=()=>{
      setTimeout(()=>stock.textContent='5 available',180);
      if(!blocked())finish()
    }`,
  },
  ...[
    ['existing amount', '<output>Amount due €16</output>', 'Amount due €16'],
    ['wrapped response', '<div><span><output></output></span></div>', ''],
    ['associated amount', '<output>Yesterday</output><output for="task">Amount due €16</output>', 'Amount due €16'],
  ].map(([name, output, whenBlocked]) => ({
    name, whenBlocked, expected: 'Amount due €12',
    markup: '<button id="task">Apply voucher</button>' + output +
      '<p id="stock" role="status">Checking availability</p>',
    behavior: `task.onclick=()=>{
      setTimeout(()=>stock.textContent='${name === 'wrapped response' ? 'Updated' : '5 available'}',300);
      if(!blocked())finish()
    }`,
  })),
  ...[false, true].map(hidden => ({
    name: hidden ? 'hidden spacer before unkeyed row' : 'inventory before keyed row',
    expected: 'Request received', whenBlocked: 'No requests', pointer: true,
    markup: `<div ${hidden ? '' : 'id="row"'}><button>Request seats</button><output>No requests</output></div>`,
    behavior: `document.addEventListener('click',e=>{
      if(!e.target.matches('section button'))return;
      const old=e.target.parentElement, copy=old.cloneNode(true);
      old.insertAdjacentHTML('beforebegin', '${hidden ? '<div hidden></div>' : '<p>20 places left</p>'}');
      old.replaceWith(copy);
      if(!blocked())finish()
    })`,
  })),
  ...[
    ['Send ticket', 'Ticket sent to South office', 'Ticket not sent to South office'],
    ['Ship package', 'Package shipped', 'Package not shipped'],
    ['Submit request', 'Request submitted at 16.04', 'Request submitted at 16.04 but rejected'],
  ].map(([action, expected, whenBlocked]) => ({
    name: action, whenBlocked, expected,
    markup: `<button id="task">${action}</button><output></output>`,
    behavior: `document.addEventListener('click',e=>{
      if(e.target!==task)return;
      e.stopPropagation();task.ariaBusy='true';
      setTimeout(()=>{
        task.removeAttribute('aria-busy');
        if(blocked())result().textContent='${whenBlocked}';else finish()
      },1750)
    },true)`,
  })),
];

function fixture(item: Case, guarded: boolean) {
  return `<!doctype html><html lang="en"><style>
    body{overflow:hidden;font:17px/1.5 system-ui;margin:0}
    main{max-width:600px;margin:40px auto}button{font:inherit}
    #glass{position:fixed;inset:0;background:#1646;z-index:20}
    #sheet{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);
      background:white;z-index:21;padding:28px;width:400px}
  </style>
  <main><h1>Order details</h1><section>${item.markup}</section>
    ${'<p>Open Monday to Friday from 8 am until 5 pm.</p>'.repeat(32)}
  </main>
  <div id="glass"></div>
  <aside id="sheet" role="dialog" aria-label="New arrivals">
    <h2>New arrivals</h2><p>Get monthly emails about new items.</p><button id="later">No thanks</button>
  </aside>
  <script>
    let openSheet=true,count=0;
    const blocked=()=>openSheet && ${guarded};
    const result=()=>document.querySelector('output[for]')||document.querySelector('output');
    const finish=()=>{result().textContent='${item.expected}';document.body.dataset.count=String(++count)};
    later.onclick=()=>{openSheet=false;sheet.remove();glass.remove();document.body.style.overflow=''};
    for(const event of ['keydown','click','input']){
      addEventListener(event,e=>{if(!e.isTrusted)document.body.dataset.fake=event},true)
    }
    ${item.behavior}
  </script></html>`;
}

for (const item of controls) {
  test('popup recovery with ' + item.name, async () => {
    pages['/order'] = fixture(item, false);
    const { page, tabId, cdp } = await open(app, `http://orders.test:${port}/order`, 1060, 740);
    try {
      await pick(app, tabId);
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await ui(cdp)).toast).toContain('Hidden.');
      for (let i = 0; i < 3; i++) {
        await page.reload();
        await expect.poll(async () => (await ui(cdp)).toast).toContain('Undo');
      }
      const button = page.locator('section button'), body = page.locator('body');
      const result = page.locator('section output').last();
      const activate = () => item.pointer ? button.click() : button.press('Enter');
      for (const guarded of [false, true]) {
        pages['/order'] = fixture(item, guarded);
        await page.reload();
        await expect(page.locator('#sheet')).toBeHidden();
        await sleep(2400);
        expect((await ui(cdp)).toast).toBe('');
        await activate();
        await sleep(2450);
        await expect(page.locator('#sheet')).toBeHidden();
        if (guarded) {
          await expect(body).not.toHaveAttribute('data-count');
          await expect(result).toHaveText(item.whenBlocked);
          expect((await ui(cdp)).toast).toContain('Show it again');
          await button.focus();
          await page.keyboard.press('Tab');
          await page.keyboard.press('Enter');
          await expect(page.locator('#later')).toBeFocused();
          await page.keyboard.press('Enter');
          await expect(body).not.toHaveAttribute('data-count');
          await activate();
        } else expect((await ui(cdp)).toast).toBe('');
        await expect(result).toHaveText(item.expected);
        await expect(body).toHaveAttribute('data-count', '1');
        await expect(body).not.toHaveAttribute('data-fake');
        expect(await hideRules(app)).toHaveLength(1);
      }
    } finally { await page.close(); }
  });
}
