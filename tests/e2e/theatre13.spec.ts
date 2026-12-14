// Real interactions only. A hidden newsletter must not leave a dead booking form.
import { expect, test, type Page } from '@playwright/test';
import { hideRules, open, pick, reset10, setup10, sleep, ui, type App } from './ui10-helpers.ts';

const pages: Record<string, string> = {};
let app: App, port: number, close: () => Promise<void>;
test.beforeAll(async () => { ({ app, port, close } = await setup10('manual', pages)); });
test.afterAll(async () => close?.());
test.beforeEach(() => reset10(app));

const field = '<label>Postcode <input id="postcode"></label>';
function fixture(lock = '', controls = field, delay = 0): string {
  return `<!doctype html><html lang="en">
    <style>
      body{margin:0;font:18px/1.4 system-ui} main{width:740px;margin:auto}
      input,button,textarea{font:inherit;padding:8px}
      #shade{position:fixed;inset:0;z-index:80;background:#2238}
      #letter{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:410px;
        z-index:81;padding:30px;background:white;border-radius:10px}
    </style>
    <header><button id="homeBtn">What's on</button><span id="clock"></span></header>
    <main><article><h1>Opening night</h1>
      <section><h2>Balcony tickets</h2><div id="booking">
        ${controls}
        <button id="reserve">Reserve seats</button><output id="result"></output>
      </div></section>
      <a href="#access">View seating plan</a>
      <div role="region" aria-label="What's on" id="listing">
        ${'<p>Arrive early for the performance. The doors open an hour before each show.</p>'.repeat(34)}
      </div></article></main>
    <script>
      let live = false, bookings = 0;
      for (const type of ['click','keydown','beforeinput','input','wheel','touchmove'])
        window.addEventListener(type, e => { if (!e.isTrusted) document.body.dataset.fake = type }, true);
      const book = () => result.textContent = 'Booked ' + (++bookings);
      reserve.onclick = book;
      const show = () => {
        live = true;
        document.body.style.overflow = 'hidden';
        document.body.insertAdjacentHTML('beforeend',
          '<div id="shade"></div><aside id="letter" role="dialog" aria-labelledby="invite"><h2 id="invite">Priority offers</h2><p>Hear about new shows by email.</p><button id="later">Next time</button></aside>');
        later.onclick = () => {
          live = false;
          if (document.querySelector('#postcode')) postcode.readOnly = false;
          reserve.disabled = false;
          document.body.style.overflow = '';
          letter.remove();
          shade.remove();
        };
        ${lock}
      };
      if (${delay}) setTimeout(show, ${delay});
      else show();
    </script></html>`;
}

async function choose(html: string) {
  pages['/tickets'] = html;
  const view = await open(app, `http://stalls.test:${port}/tickets`, 1080, 760);
  await pick(app, view.tabId);
  await view.page.keyboard.press('Enter');
  await expect.poll(async () => (await ui(view.cdp)).toast).toContain('Hidden.');
  return view;
}

async function tryReserve(page: Page) {
  // Native disabled buttons never become actionable for locator.click().
  const rect = (await page.locator('#reserve').boundingBox())!;
  await page.mouse.click(rect.x + 25, rect.y + 20);
}

const stopped = `document.addEventListener('click', e => {
  if (live && e.target === reserve) e.stopPropagation();
}, true);`;
const timer = `const tick = () => { if (live) {
  clock.textContent = Math.ceil(120000 - performance.now()) + ' ms left';
  requestAnimationFrame(tick);
} }; tick();`;
const before = 'postcode.onbeforeinput = e => { if (live) e.preventDefault() };';
const key = 'postcode.onkeydown = e => { if (live && e.key.length === 1) e.preventDefault() };';

for (const [action, name, lock, controls] of [
  ['type', 'readonly text', 'postcode.readOnly = true', field],
  ['type', 'lost focus while typing', 'postcode.onfocus = () => setTimeout(() => { if (live) postcode.blur() }, 180)', field],
  ['pause', 'lost focus after pausing', 'postcode.oninput = () => setTimeout(() => { if (live) postcode.blur() }, 120)', field],
  ['focus', 'redirect to button', 'postcode.onfocus = () => setTimeout(() => { if (live) homeBtn.focus() }, 120)', field],
  ['type', 'cancelled edit', before, field],
  ['type', 'combo', key, '<input type="search" role="combobox" aria-expanded="false" aria-label="Seat" id="postcode">'],
  ['type', 'textarea', key, '<textarea aria-label="Access needs" id="postcode"></textarea>'],
  ['book', 'disabled button', 'reserve.disabled = true', ''],
  ['book', 'capture with countdown', stopped + timer, field],
  ['book', 'capture with a nearby countdown', 'booking.append(clock);' + stopped + timer, field],
  ['wheel', 'named reading region', 'listing.addEventListener("wheel", e => { if (live) e.preventDefault() }, { passive: false })', field],
] as const) {
  test(`restore native dismissal after ${name}`, async () => {
    const { page } = await choose(fixture(lock, controls));
    const booking = action === 'book';
    const wheel = action === 'wheel';
    const attempt = async () => {
      if (booking) await tryReserve(page);
      else if (wheel) {
        await page.mouse.move(465, 550);
        await page.mouse.wheel(0, 320);
      } else {
        await page.locator('#postcode').click();
        if (action === 'pause') await sleep(1250);
        if (action !== 'focus') await page.keyboard.type('BN218', { delay: 85 });
      }
    };
    await attempt();
    await expect(page.locator('#letter')).toBeVisible();
    await expect.poll(async () => (await hideRules(app)).length).toBe(0);
    if (name === 'disabled button') await expect(page.locator('#reserve')).toBeDisabled();
    if (name === 'readonly text') await expect(page.locator('#postcode')).toHaveAttribute('readonly', '');
    await expect(page.locator('#result')).toBeEmpty();
    await page.locator('#later').click();
    if (!booking && !wheel) await page.locator('#postcode').fill('');
    await attempt();
    if (booking) await expect(page.locator('#result')).toHaveText('Booked 1');
    else if (wheel) await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(180);
    else {
      if (action === 'focus') await page.keyboard.type('BN218');
      await expect(page.locator('#postcode')).toHaveValue('BN218');
    }
    await expect(page.locator('body')).not.toHaveAttribute('data-fake');
    await page.close();
  });
}

test('cancellation and missed clicks after three healthy revisits still restore dismissal', async () => {
  const { page, cdp } = await choose(fixture());
  for (let visit = 1; visit <= 5; visit++) {
    pages['/tickets'] = fixture(visit === 4 ? before : visit === 5 ? stopped + timer : '', field, visit === 5 ? 1500 : 0);
    await page.reload();
    await expect(page.locator('#letter')).toBeAttached();
    await expect(page.locator('#letter')).toBeHidden();
    if (visit <= 3) await expect.poll(async () => (await ui(cdp)).toast).toContain('Winnow hid');
    else await sleep(2600);
    if (visit === 5) await tryReserve(page);
    else {
      await page.locator('#postcode').click();
      await page.keyboard.type('BN218');
    }
    if (visit <= 3) await expect(page.locator('#postcode')).toHaveValue('BN218');
    else {
      await expect(page.locator('#letter')).toBeVisible();
      expect(await hideRules(app)).toHaveLength(1);
      await page.locator('#later').click();
      await page.locator('#reserve').click();
      await expect(page.locator('#result')).toHaveText('Booked 1');
    }
  }
  await page.close();
});

test('a delegated booking can succeed after a delay alongside a running timer', async () => {
  const { page } = await choose(fixture(timer + `
    document.addEventListener('click', e => {
      if (e.target === reserve) { e.stopPropagation(); e.preventDefault(); setTimeout(book, 220); }
    }, true);
  `));
  for (const again of [false, true]) {
    if (again) await page.reload();
    await expect(page.locator('#letter')).toBeHidden();
    await tryReserve(page);
    await expect(page.locator('#result')).toHaveText('Booked 1');
    await sleep(500);
    await expect(page.locator('#letter')).toBeHidden();
    expect(await hideRules(app)).toHaveLength(1);
  }
  await page.close();
});

test('conditional membership, unavailable offers and normal edits remain usable', async () => {
  const { page } = await choose(fixture(`
    agree.onchange = () => member.disabled = join.disabled = !agree.checked;
    postcode.onbeforeinput = e => { if (e.data === '!') e.preventDefault() };
  `, `
    <div><input id="agree" type="checkbox"><label for="agree">Accept terms</label>
      <div><input disabled id="member"><button disabled id="join">Join</button></div>
    </div><button disabled id="full">Sold out</button>${field}
  `));
  await expect(page.locator('#member')).toBeDisabled();
  const full = (await page.locator('#full').boundingBox())!;
  await page.mouse.click(full.x + 15, full.y + 15);
  await page.locator('#agree').check();
  await page.locator('#member').fill('12345');
  await page.locator('#postcode').click();
  await page.keyboard.type('B!N!2');
  await expect(page.locator('#postcode')).toHaveValue('BN2');
  await expect(page.locator('#member')).toHaveValue('12345');
  await expect(page.locator('#letter')).toBeHidden();
  await page.close();
});

test('a nested map in a named reading region can use the wheel', async () => {
  const { page } = await choose(fixture(`
    listing.tabIndex = 0;
    const map = document.createElement('div');
    map.id = 'map';
    map.style.height = '240px';
    map.textContent = 'Seating map';
    listing.prepend(map);
    map.addEventListener('wheel', e => { e.preventDefault(); map.textContent = 'Zoomed' }, { passive: false });
  `));
  await page.locator('#map').hover();
  await page.mouse.wheel(0, 320);
  await expect(page.locator('#map')).toHaveText('Zoomed');
  await sleep(380);
  await expect(page.locator('#letter')).toBeHidden();
  await page.close();
});

test('a required field can keep its own submit button disabled', async () => {
  const { page } = await choose(fixture(`
    reserve.disabled = true;
    const form = document.createElement('form');
    booking.before(form);
    form.append(booking);
    form.onsubmit = e => e.preventDefault();
    postcode.oninput = () => { reserve.disabled = false };
  `, '<input id="postcode" aria-label="Postcode" required>'));
  await tryReserve(page);
  await sleep(180);
  await expect(page.locator('#reserve')).toBeDisabled();
  await expect(page.locator('#letter')).toBeHidden();
  await page.locator('#postcode').click();
  await page.keyboard.type('BN218');
  await tryReserve(page);
  await expect(page.locator('#result')).toHaveText('Booked 1');
  await page.close();
});
