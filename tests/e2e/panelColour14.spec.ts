// The browser can paint the extension canvas differently from the computed
// body colour. Check glyphs in the actual panel, excluding edges and rings.
import { test, expect, type Page } from '@playwright/test';
import { open, setup10, type App } from './ui10-helpers.ts';
import { writeFile } from 'node:fs/promises';

let app: App, port: number, close: () => Promise<void>;
test.beforeAll(async () => {
  ({ app, port, close } = await setup10('auto', { '/news': '<!doctype html><h1>Today</h1><p>News and features from the coast.</p>' }));
});
test.afterAll(async () => close?.());

async function ink(panel: Page, page: Page, selector: string, png: Buffer) {
  const bounds = await panel.locator(selector).boundingBox();
  expect(bounds).not.toBeNull();
  return page.evaluate(async ({ data, rect }) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const canvas = document.createElement('canvas');
    const w = canvas.width = Math.floor(rect.width) - 8;
    const h = canvas.height = Math.floor(rect.height) - 6;
    const g = canvas.getContext('2d')!;
    g.drawImage(img, -Math.round(rect.x) - 4, -Math.round(rect.y) - 3);
    const rgba = g.getImageData(0,0,w,h).data;
    const histogram = new Map<number,number>();
    const linear = (n: number) => n < 10.32 ? n / (255 * 12.92) : ((n / 255 + .055) / 1.055) ** 2.4;
    for (let i = 0; i < rgba.length; i += 4) {
      const y = .2126 * linear(rgba[i]) + .7152 * linear(rgba[i+1]) + .0722 * linear(rgba[i+2]);
      histogram.set(y, (histogram.get(y) ?? 0) + 1);
    }
    const [[bg]] = [...histogram].sort((a,b) => b[1] - a[1]);
    let legible = 0;
    for (const [value, pixels] of histogram) {
      if ((Math.max(value,bg)+.05)/(Math.min(value,bg)+.05) >= 4.5) legible += pixels;
    }
    return legible;
  }, { data: png.toString('base64'), rect: bounds! });
}

for (const scheme of ['default','dark','light'] as const) for (const forced of ['active','none'] as const) {
  test('panel text on the painted canvas ' + scheme + ' / ' + forced, async () => {
    const { page, tabId } = await open(app, 'http://coastal.test:' + port + '/news', 920, 680);
    const panel = await app.context.newPage();
    try {
      await panel.setViewportSize({width:320,height:490});
      await panel.emulateMedia({forcedColors:forced, reducedMotion:'reduce',
        ...(scheme==='default' ? {} : {colorScheme:scheme})});
      await panel.goto('chrome-extension://' + app.extensionId + '/popup.html?tab=' + tabId);
      const pick = panel.locator('#pick');
      await expect(pick).toBeVisible();
      await expect(panel.locator('#host')).toContainText('coastal.test');
      for (let i=0; i<8 && !(await pick.evaluate(el=>el===document.activeElement)); i++)
        await panel.keyboard.press('Tab');
      await expect(pick).toBeFocused();
      const png = await panel.screenshot({scale:'css'});
      if (process.env.WINNOW_PANEL_SHOTS) await writeFile(process.env.WINNOW_PANEL_SHOTS + '/' + scheme + '-' + forced + '.png', png);
      for (const label of ['header h1','#host','#pick','#run','#headline']) {
        expect.soft(await ink(panel,page,label,png),label).toBeGreaterThan(16);
      }
    } finally { await panel.close(); await page.close(); }
  });
}
