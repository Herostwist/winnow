import { expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { configure, launchWithExtension, tabIdForPage } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
const panel = '<small>Advertisement</small><h3>Summit Gear</h3><p>Save 25% off winter essentials</p><button>Shop outerwear</button>';
test.beforeAll(async () => {
  app = await launchWithExtension({ headless: true, offline: true, mapAll: true });
  await configure(app.sw, { mode: 'auto', debug: true, backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => { await app?.close(); });

async function visit(content: string, width: number, check: (page: Page) => Promise<void>, sameSite = false) {
  const page = await app.context.newPage();
  try {
    await page.setViewportSize({width, height: 760});
    await page.addInitScript(() => {
      if (window !== top) return;
      new MutationObserver(changes => {
        const frame = document.querySelector('iframe');
        if (frame && changes.some(c => (c.target as Element).contains(frame))) frame.setAttribute('data-touched', '1');
      }).observe(document, { subtree: true, attributeFilter: ['data-winnow', 'data-winnow-group'] });
    });
    await page.route('**/*', route => {
      const child = new URL(route.request().url()).pathname === '/tile';
      const html = child
        ? '<style>body{font:16px Arial}h3,p{margin:8px 0}</style><body><section>' + content +
          '</section><script>document.addEventListener("click", e => {if (e.isTrusted) e.target.dataset.used=1})</script>'
        : '<style>iframe{border:none;width:100%;height:190px}body{max-width:680px;margin:auto}</style>' +
          '<main><h1>Explore the park</h1><p>Trail conditions</p><iframe title="Trail update" src="https://' +
          (sameSite ? 'hiking' : 'providers') + '.test/tile"></iframe><p id="notice">South entrance closed today</p>' +
          '<button onclick="this.dataset.used=1">Plan a walk</button></main>';
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset=utf-8>' + html });
    });
    await page.goto('https://hiking.test/guide');
    const y = () => page.locator('#notice').evaluate(e => e.getBoundingClientRect().top);
    const before = await y();
    await check(page);
    expect(Math.abs(await y() - before)).toBeLessThanOrEqual(4);
    await page.getByRole('button', { name: 'Plan a walk' }).click();
    await expect(page.locator('button')).toHaveAttribute('data-used','1');
  } finally { await page.close(); }
}

for (const width of [360, 1152]) {
  test('one self-disclosed text offer leaves the trail notice still at width ' + width, async () => {
    await visit(panel, width, async page => {
      const frame = page.locator('iframe');
      await expect(frame).toBeHidden({timeout: 6000});
      const tab = await tabIdForPage(app.sw, page);
      const dump = await app.sw.evaluate(id => (globalThis as any).chrome.tabs.sendMessage(id, { type: 'dump' }, { frameId: 0 }), tab);
      expect(JSON.stringify(dump)).not.toMatch(/Summit Gear|winter essentials|outerwear/i);
      await page.waitForTimeout(1500);
      await expect(frame).toBeHidden();
    });
  });
}

for (const [name, html] of Object.entries({
  'a shop of the publisher itself': panel,
  'a sponsor credit': panel.replace('Advertisement','Sponsored by'),
  'a missing offer': panel.replace('Save 25% off winter essentials','Take good boots to the summit'),
  'an extra independent action': panel + '<button>Emergency contact</button>',
  'an earlier editorial note': '<p>Snow at the summit</p>' + panel,
  'an unlabelled sale': panel.replace('Advertisement', 'Member benefit'),
  'a hidden disclosure': panel.replace('<small>', '<small style="opacity:0">'),
  'a button with a different accessible name': panel.replace('<button>', '<button aria-label="Show path closures">'),
  'an opening hours action': panel.replace('Shop outerwear','Shop opening hours'),
  'a quoted example': '<blockquote>' + panel + '</blockquote>',
  'a form': panel + '<input type="search">',
})) {
  test('button offer guard keeps ' + name, async () => {
    await visit(html, 920, async page => {
      await page.waitForTimeout(2300);
      await expect(page.locator('iframe')).not.toHaveAttribute('data-touched','1');
      const button = page.frameLocator('iframe').locator('button').first();
      await button.click({timeout: 2500});
      await expect(button).toHaveAttribute('data-used','1');
    }, name === 'a shop of the publisher itself');
  });
}
test('rewriting just the promotion text restores a working control', async () => {
  await visit(panel, 500, async page => {
    const frame = page.locator('iframe');
    await expect(frame).toBeHidden({timeout: 6000});
    const child = page.frames().find(f => f.url().endsWith('/tile'))!;
    await child.evaluate(() => { document.querySelector('small')!.firstChild!.nodeValue = 'Services'; });
    await expect(frame).toBeVisible({timeout: 2500});
    const button = child.locator('button');
    await button.click({timeout: 2500});
    await expect(button).toHaveAttribute('data-used','1');
  });
});
