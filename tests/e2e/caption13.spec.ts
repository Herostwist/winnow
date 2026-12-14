// A paid picture does not own a publisher's words or controls in the same section.
import { test, expect, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { configure, launchWithExtension } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
const picture = '<img width="600" height="140" src="/pic" alt="25% off mountain bikes">';
const icon = '<img width="22" height="22" alt="" src="/pic">';
const caption = '<small>Advertisement</small>';
const notice = 'The 21:37 ferry will use the south quay. The accessible ramp is by the ticket office.';
const listen = '<button data-site aria-label="Listen to this article">♫</button>';
const sale = picture + '<span>Shop now</span>';
const link = (contents: string, href = 'https://cycles.test/offer') => `<a data-offer href="${href}">${contents}</a>`;
const article = '<p>The council has published a revised timetable for the summer. Printed copies will be available on the pier.</p>';

test.beforeAll(async () => {
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { mode: 'auto', backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => { await app?.close(); });

async function checkSection(body: string, check: (page: Page) => Promise<void>): Promise<void> {
  const page = await app.context.newPage();
  try {
    await page.setViewportSize({ width: 1150, height: 800 });
    await page.addInitScript(() => {
      const losses = ((window as any).losses = []) as string[];
      new MutationObserver(records => {
        for (const record of records) {
          const el = record.target as Element;
          const mark = el.getAttribute(record.attributeName!);
          if ((mark === 'hide' || mark === 'hold') && (el.closest('[data-site]') || el.querySelector('[data-site]')))
            losses.push(el.outerHTML.slice(0, 180));
        }
      }).observe(document, { subtree: true, attributeFilter: ['data-winnow', 'data-winnow-group'] });
      document.addEventListener('click', e => {
        if (!(e.target instanceof HTMLButtonElement) || !e.isTrusted) return;
        e.preventDefault();
        e.target.dataset.playing = 'yes';
      });
    });
    await page.route('**/*', route => {
      if (route.request().url().endsWith('/pic')) return route.fulfill({
        contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="140"><rect width="600" height="140" fill="#673"/></svg>',
      });
      return route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta charset=utf-8>
        <style>body{width:850px;margin:auto;font:16px/1.4 Georgia}section{width:620px;padding:10px;margin:auto}
        small{display:block;font:12px Arial}img{display:block}@media(min-width:1100px){.compact{display:none}}</style>
        <h1>Daily crossings</h1><section>${body}</section>${article.repeat(10)}` });
    });
    await page.goto('http://quay.test/news');
    await page.waitForTimeout(1400);
    await check(page);
    expect(await page.evaluate(() => (window as any).losses)).toEqual([]);
  } finally { await page.close(); }
}

async function play(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'Listen to this article' });
  await button.click({ timeout: 2500 });
  await expect(button).toHaveAttribute('data-playing', 'yes');
}

for (const [name, body] of Object.entries({
  'inline formatting': caption + link('<span>' + picture + '</span>'),
  'a call to action': caption + link(sale),
  'a dividing rule': caption + '<hr>' + link(picture),
  'an icon in the same link': caption + link(picture + icon),
})) {
  test(`the notice survives ${name}, and the banner and disclosure go`, async () => {
    await checkSection(body + `<p data-site>${notice}</p>`, async page => {
      await expect(page.getByText(notice)).toBeVisible();
      await expect(page.locator('small')).toBeHidden();
      await expect(page.locator('[data-offer]')).toBeHidden();
    });
  });
}

test('the site audio button works beside a decorated offer', async () => {
  for (const contents of [picture + icon, icon + picture, sale]) {
    await checkSection(caption + link(contents) + listen, async page => {
      await expect(page.locator('[data-offer]')).toBeHidden();
      await expect(page.locator('small')).toBeHidden();
      await play(page);
    });
  }
});

test('site text survives without its own layout box and after a CSS-only change', async () => {
  for (const attrs of ['style="display:contents"', 'class="compact"']) {
    await checkSection(caption + link(sale) + `<p data-site ${attrs}>${notice}</p>`, async page => {
      await expect(page.locator('[data-offer]')).toBeHidden();
      await page.setViewportSize({ width: 1000, height: 800 });
      await expect(page.getByText(notice)).toBeVisible();
    });
  }
});

test('new publisher text is visible on the first frame after a collapsed banner', async () => {
  for (const kind of ['paragraph', 'text', 'status']) {
    await checkSection(caption + '<hr>' + link('<span>' + picture + '</span>'), async page => {
      await expect(page.locator('section')).toBeHidden();
      const visible = await page.evaluate(async ({ kind, notice }) => {
        const text = document.createTextNode(notice);
        const item = kind === 'text' ? text : document.createElement(kind === 'status' ? 'div' : 'p');
        if (item instanceof Element) {
          item.setAttribute('data-site', '');
          if (kind === 'status') item.setAttribute('role', 'status');
          item.append(text);
        }
        document.querySelector('section')!.append(item);
        const range = document.createRange();
        range.selectNodeContents(text);
        await new Promise(resolve => requestAnimationFrame(resolve));
        return { notice: range.getBoundingClientRect().width > 0,
          banner: !!document.querySelector('[data-offer] img')!.getClientRects().length,
          label: !!document.querySelector('small')!.getClientRects().length };
      }, { kind, notice });
      expect(visible, kind).toEqual({notice:true, banner:false, label:false});
      await expect(page.locator('[data-offer]')).toBeHidden();
      await page.waitForTimeout(850);
      await expect(page.getByText(notice)).toBeVisible();
      await expect(page.locator('small')).toBeHidden();
    });
  }
});

test('an ad information button and a continuation line belong to the advert', async () => {
  await checkSection(caption + link(sale) + '<button aria-label="Why this ad?">ⓘ</button><p>Article continues below this ad</p>',
    async page => { await expect(page.locator('section')).toBeHidden(); });
});

test('an interactive widget inside a link does not become part of the picture', async () => {
  await checkSection(caption + link(picture + listen), play);
});

test('a less certain caption never extends a hide over the surrounding notice or a divider control', async () => {
  for (const body of [
    '<div>' + link(picture) + '</div>',
    '<hr data-site role="separator" aria-label="Resize columns" tabindex="0">' + link(picture),
    '<div style="height:3px"></div>' + link(picture),
  ]) {
    await checkSection(caption + body + `<p data-site>${notice}</p>`, async page => {
      await expect(page.getByText(notice)).toBeVisible();
      for (const item of await page.locator('[data-site]').all()) await expect(item).toBeVisible();
    });
  }
});

test('other pictures, article text and local artwork guides are not banner decoration', async () => {
  for (const body of [
    link(picture + '<img src="/pic" width="600" height="145" alt="Another illustration">'),
    link(picture + '<span>Read the full story</span>'),
    link('<span>' + picture + '</span>', '/artwork-guide'),
  ]) {
    await checkSection(caption + body + `<p data-site>${notice}</p>`, async page => {
      await expect(page.getByText(notice)).toBeVisible();
      await expect(page.locator('[data-offer]')).toBeVisible();
    });
  }
});

for (const kind of ['wrapper', 'character data', 'nested control', 'nested text']) {
  test('banner keeps its boundary on the first frame of a site update — ' + kind, async () => {
    const extra = kind === 'wrapper' ? '' : '<p>Article continues below this ad</p>';
    await checkSection(caption + link(picture) + extra, async page => {
      await expect(page.locator('section')).toBeHidden();
      const view = await page.evaluate(async ({ kind, notice, listen }) => {
        const section = document.querySelector('section')!;
        if (kind === 'wrapper') section.insertAdjacentHTML('beforeend', '<aside><p>' + notice + '</p></aside>');
        else if (kind === 'character data') section.querySelector('p')!.firstChild!.nodeValue = notice;
        else section.querySelector('p')!.innerHTML = kind === 'nested control' ? listen : '<span>' + notice + '</span>';
        await new Promise(resolve => requestAnimationFrame(resolve));
        const visible = (q: string) => !!section.querySelector(q)!.getClientRects().length;
        return { site: visible(kind === 'nested control' ? 'button' : 'p'), banner: visible('img'), label: visible('small') };
      }, {kind, notice, listen});
      expect(view).toEqual({site: true, banner: false, label: false});
      await page.waitForTimeout(750);
      if (kind === 'nested control') await play(page);
      else await expect(page.getByText(notice)).toBeVisible();
      await expect(page.locator('[data-offer]')).toBeHidden();
    });
  });
}

const marks = (owned: boolean) => '<div style="display:flex">' +
  ['Rail', 'Bus', 'Ferry', 'Cab'].map(name =>
    `<a ${owned ? 'data-site' : 'data-offer'} href="https://${name}.test/"><img width="150" height="80" src="/pic" alt="${name}"></a>`
  ).join('') + '</div>';

test('a disclosure on a row of linked logos never singles out its first logo', async () => {
  await checkSection('<div>' + caption + marks(false) + '</div>', async page => {
    await expect(page.getByRole('link')).toHaveCount(0);
    await expect(page.locator('small').locator('..')).toHaveAttribute('data-winnow', 'hide');
    await expect(page.locator('small')).toBeHidden();
  });
});

test('a directory after an empty advertising slot retains every linked logo', async () => {
  await checkSection('<div>' + caption + '<div></div><h2>Local transport providers</h2>' + marks(true) + '</div>', async page => {
    expect(await page.getByRole('link').count()).toBe(4);
    await expect(page.getByRole('heading', { name: 'Local transport providers' })).toBeVisible();
  });
});

test('an adjacent transport directory with a local link or an action stays usable', async () => {
  for (const row of [
    marks(true).replace('https://Ferry.test/', '/timetable'),
    marks(true).replace('</div>', listen + '</div>'),
    marks(true).replace('display:flex', 'display:grid').replace('<div ', '<div role="navigation" '),
  ]) {
    await checkSection('<div>' + caption + row + '</div>', async page => {
      expect(await page.getByRole('link').count()).toBe(4);
      if (row.includes(listen)) await play(page);
    });
  }
});

test('a separate directory with list markup keeps every provider and its heading', async () => {
  const list = marks(true).replace('<div style="display:flex">', '<ul style="display:flex">')
    .replace('</div>', '</ul>').replaceAll('<a ', '<li><a ').replaceAll('</a>', '</a></li>');
  for (const row of [list, marks(true).replaceAll('width="150"', 'width="95"')]) {
    await checkSection('<div>' + caption + '<h2>Local transport providers</h2>' + row + '</div>', async page => {
      expect(await page.getByRole('link').count()).toBe(4);
      await expect(page.getByRole('heading', { name: 'Local transport providers' })).toBeVisible();
    });
  }
});

test('a paid row reused for a local directory gives back its links and action', async () => {
  await checkSection('<div>' + caption + marks(false) + '</div>', async page => {
    await expect(page.locator('small').locator('..')).toHaveAttribute('data-winnow', 'hide');
    await page.locator('small').evaluate((el, button) => {
      const row = el.nextElementSibling!;
      row.insertAdjacentHTML('beforebegin', '<h2>Which crossing?</h2>');
      row.insertAdjacentHTML('beforeend', button);
    }, listen);
    await expect(page.getByRole('heading', { name: 'Which crossing?' })).toBeVisible();
    await expect(page.getByRole('link')).toHaveCount(4);
    await play(page);
  });
});
