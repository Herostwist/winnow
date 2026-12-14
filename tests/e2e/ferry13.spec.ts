// A publisher can insert a boarding notice beside a responsive advert,
// including while its space is reserved for a reader.
import { test, expect, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { configure, launchWithExtension } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
test.beforeAll(async () => {
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { mode: 'auto', backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => { await app?.close(); });

const picture = '<a href="http://outerwear.test/sale"><img src="/poster" width="300" height="250" alt="Hiking gear 25% off"></a>';
const label = '<small>Advertisement</small>';
const figure = '<figure>' + picture + '</figure>';
const notice = '<p>Morning ferries now leave from the east pier. Use Gate F for step-free boarding.</p>';
const button = '<button>Listen to the timetable</button>';
const copy = 'Bus services will run every fifteen minutes during the repairs. The winter timetable starts this Friday.';
const story = '<article>' + ('<p>' + copy + '</p>').repeat(20) + '</article>';

async function check(width: number, initial: string, verify: (page: Page) => Promise<void>) {
  const page = await app.context.newPage();
  try {
    await page.setViewportSize({ width, height: 780 });
    await page.route('**/*', route => {
      if (route.request().url().endsWith('/poster')) return route.fulfill({ contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="250"><rect width="300" height="250" fill="#264"/></svg>' });
      return route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset=utf-8>
        <style>body{font:16px/1.4 Georgia;width:min(850px,94vw);margin:15px auto}
        section{margin:12px 0;width:min(420px,94%);padding:10px;border:1px solid #ccc}
        small{font:12px Arial;display:block}img{display:block;max-width:100%;height:auto}
        figure,section>div{width:264px;margin:0}button{font:18px Arial}</style>
        <h1>Channel crossing</h1><h2>Ferry changes</h2><section>${initial}</section>${story}
        <script>document.addEventListener('click',e=>{if(e.target.matches('button')&&e.isTrusted)e.target.dataset.used='yes'})</script>` });
    });
    await page.goto('http://crossing.test/timetable');
    await page.waitForTimeout(1400);
    await verify(page);
  } finally { await page.close(); }
}

async function checkNotice(page: Page) {
  await expect(page.getByText(/Use Gate F/)).toBeVisible();
  expect(await page.locator('body').ariaSnapshot()).toContain('Gate F');
}

for (const [kind, content] of Object.entries({
  'responsive figure': figure,
  'explicit dimensions': figure.replace('300', '264').replace('250', '220'),
  'nested wrappers': '<div><div><div><div>' + picture + '</div></div></div></div>',
  'hidden spacer': '<div><span hidden></span>' + picture + '</div>',
  'a sibling within the figure': '<figure>' + picture + notice + '</figure>',
})) {
  test('publisher copy beside ' + kind + ' stays in the reading order', async () => {
    await check(1120, label + content + (content.includes(notice) ? '' : notice), async page => {
      await checkNotice(page);
      await expect(page.locator('img')).toBeHidden();
      await expect(page.locator('small')).toBeHidden();
    });
  });
}

test('an intervening status, semantic wrapper or local destination cannot cost a passenger notice', async () => {
  for (const content of [
    '<figure role="group" aria-label="Transport updates">' + picture + '</figure>',
    '<figure>Update from the harbour master' + picture + '</figure>',
    figure.replace('http://outerwear.test/sale', '/posters'),
  ]) {
    await check(390, label + content + notice, async page => {
      await checkNotice(page);
      await expect(page.locator('img')).toBeVisible();
    });
  }
});

for (const width of [390, 1120]) for (const phase of ['collapsed', 'after scrolling', 'after scrolling (div)', 'held']) {
  test('late information at ' + width + 'px — ' + phase, async () => {
    const held = phase === 'held';
    const block = phase.endsWith('(div)') ? '<div>' + picture + '</div>' : figure;
    await check(width, held ? '' : label + block, async page => {
      if (phase.endsWith('(div)')) await expect(page.locator('section')).toBeHidden();
      if (phase !== 'collapsed') {
        await page.mouse.wheel(0, 64);
        await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
      }
      if (held) await page.locator('section').evaluate((s, html) => { s.innerHTML = html; }, label + figure);
      await expect(page.locator('img')).toBeHidden();
      await expect(page.locator('small')).toBeHidden();
      await page.waitForTimeout(650);
      const extra = width === 390 ? notice : button;
      const frames = await page.evaluate(async html => {
        const section = document.querySelector('section')!;
        const image = section.querySelector('img')!;
        const caption = section.querySelector('small')!;
        const article = document.querySelector('article')!;
        const top = article.getBoundingClientRect().top;
        const reserved = image.getClientRects().length > 0;
        section.insertAdjacentHTML('beforeend', html);
        const added = section.lastElementChild!;
        const visible = (el: Element) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
        const end = performance.now() + 1200;
        const samples = [];
        do {
          await new Promise(resolve => requestAnimationFrame(resolve));
          samples.push({ returned: visible(image) || visible(caption), lost: !visible(added),
            shift: article.getBoundingClientRect().top - top });
        } while (performance.now() < end);
        return { reserved, samples };
      }, extra);
      expect(frames.reserved).toBe(held);
      expect(frames.samples.filter(f => f.returned || f.lost)).toEqual([]);
      // Allow for the newly inserted text and its margins, never another
      // full image of space. Check every frame rather than only the end.
      expect(Math.max(...frames.samples.map(f => Math.abs(f.shift)))).toBeLessThan(block === figure ? 100 : 140);
      if (extra === notice) await checkNotice(page);
      else {
        const control = page.getByRole('button', { name: 'Listen to the timetable' });
        await control.click({ timeout: 2500 });
        await expect(control).toHaveAttribute('data-used', 'yes');
      }
    });
  });
}
