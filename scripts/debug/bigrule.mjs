import { startFixtureServer } from '../../fixtures/server.mjs';
import { configure, launchWithExtension } from '../../tests/harness.mjs';
const fx = await startFixtureServer(0); const port = fx.address().port;
const app = await launchWithExtension({ headless: true, dist: process.argv[2] });
await configure(app.sw, { schema: 2, mode: 'manual', alwaysRun: [], neverRun: [], highlightOnly: false, debug: false, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
await app.sw.evaluate(() => chrome.storage.local.set({ userRules: [{ id: 'bigrule01', site: 'marketsquare.test', action: 'hide', sig: '', shape: 'div|page.wrap||30x30', path: 'div.wrap.page', text: 'x', created: Date.now(), expires: Date.now() + 86400000 }] }));
const page = await app.context.newPage();
page.on('console', (m) => console.log('console', m.text()));
await page.goto(`http://marketsquare.test:${port}/shop.html`);
for (const t of [300, 1000, 3000]) {
  await page.waitForTimeout(t);
  console.log(t, await page.evaluate(() => ({ hosts: document.querySelectorAll('winnow-overlay').length, toast: !!document.querySelector('winnow-overlay[data-winnow-toast]'), cls: document.querySelector('winnow-overlay[data-winnow-toast]')?.shadowRoot?.querySelector('.t')?.className, marks: document.querySelectorAll('[data-winnow]').length })));
}
await app.close(); fx.close();
