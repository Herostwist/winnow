// A concurrent scan can have /story, / and a second copy of / open together.
// Keep an independent identity check in the test by using the tab title.
import { test, expect } from '@playwright/test';
import * as harness from '../harness.mjs';

test('measurement uses its own document even with a prefix and a duplicate URL', async () => {
  const app = await harness.launchWithExtension({headless:true,mapAll:true,offline:true});
  try {
    await harness.configure(app.sw, { mode: 'manual' }, '');
    await app.context.route(/^https?:/, r => r.fulfill({contentType:'text/html',
      body:'<!doctype html><title>Study</title><main><h1>Content</h1><section style="width:620px"><small>Advertisement</small><a href="http://merchant.test/offer"><img width="600" height="140" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22600%22 height=%22140%22/%3E"></a></section></main>'}));
    const url = 'http://measurement.test/';
    const tabs = [];
    for (const [i, target] of [url+'story', url, url].entries()) {
      const page = await app.context.newPage();
      await page.goto(target);
      const title = 'Study ' + i;
      await page.evaluate(name => {document.title = name}, title);
      tabs.push({page,title});
    }
    const selected = [];
    const ids = [];
    for (const {page} of tabs) {
      const id = await harness.tabIdForPage(app.sw, page);
      ids.push(id);
      selected.push(await app.sw.evaluate(async id => (await chrome.tabs.get(id)).title,id));
    }
    expect(selected).toEqual(tabs.map(t => t.title));
    expect(await harness.tabIdFor(app.sw, url+'story')).toBe(ids[0]);
    expect(await harness.tabIdFor(app.sw, url)).toBe(-1);
    expect(await harness.runOnTab(app.sw, url)).toBe(false);
    await tabs[1].page.evaluate(() => history.replaceState({}, '', '/updated'));
    expect(await harness.runOnTabId(app.sw, ids[1])).toBe(true);
    await expect(tabs[1].page.locator('img')).toBeHidden();
    for (const i of [0,2]) await expect(tabs[i].page.locator('img')).toBeVisible();
    expect(await harness.runOnTab(app.sw, url)).toBe(true);
    await expect(tabs[2].page.locator('img')).toBeHidden();
    await expect(tabs[0].page.locator('img')).toBeVisible();
  } finally { await app.close(); }
});
