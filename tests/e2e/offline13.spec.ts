import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { configure, launchWithExtension, runOnTab, tabIdFor, waitForQuiet } from '../harness.mjs';

// New disposable profile, offline from startup. Only the document is supplied
// from memory. No fixture web server, local inference service or model cache.
test('a fresh offline profile can use the packaged classifier in both modes', async () => {
  const app = await launchWithExtension({headless:true, mapAll:true, offline:true});
  try {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="216" height="122"><rect width="216" height="122" fill="#286"/></svg>';
    const html = (await readFile(new URL('../../fixtures/hiddenlabel.html',import.meta.url),'utf8'))
      .replaceAll(':{{PORT}}', '').replace(/src="\/img\/[^"]+"/g, 'src="data:image/svg+xml,' + encodeURIComponent(svg) + '"');
    const attempts: string[] = [];
    const host = 'http://offline-shop.test/';
    await app.context.route(/^https?:/, route => {
      const request = route.request();
      if (request.isNavigationRequest() && request.url().startsWith(host))
        return route.fulfill({contentType:'text/html',body:html});
      attempts.push(request.url());
      return route.abort();
    });
    for (const mode of ['auto','manual']) {
      // Keep the default backend, including its hybrid setting.
      await configure(app.sw,{mode,debug:true});
      const page = await app.context.newPage();
      const url = host + mode;
      await page.goto(url);
      expect(await page.evaluate(()=>navigator.onLine)).toBe(false);
      const card = page.locator('[gt-name="visible-sponsored"]');
      expect(await card.locator('img').evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      if (mode === 'manual') {
        await page.waitForTimeout(600);
        await expect(card).toBeVisible();
        expect(await runOnTab(app.sw,url)).toBe(true);
      }
      const tab = await tabIdFor(app.sw,url);
      await waitForQuiet(app.sw,tab);
      await expect(card).toBeHidden();
      await expect(page.locator('[gt=neg]:visible')).toHaveCount(4);
      const dump = await app.sw.evaluate(t=>chrome.tabs.sendMessage(t,{ type:'dump' },{ frameId:0 }),tab);
      expect(JSON.stringify(dump)).toMatch(/built-in model \d+%/);
      await page.close();
    }
    expect(attempts).toEqual([]);
  } finally { await app.close(); }
});
