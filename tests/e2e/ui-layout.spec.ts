// Round 5 layout (reviewer 3's M5, m10, m12): Settings with 20 corrections (long site names,
// long excerpts) and the onboarding page never scroll sideways, from a phone-width window to a
// wide desktop; and a scan that hides nothing leaves no "0" on the toolbar badge.
import { test, expect, type Worker, type BrowserContext } from '@playwright/test';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { configure, launchWithExtension, runOnTab, tabIdFor, waitForQuiet } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; extensionId: string; close: () => Promise<void> };
let fixtures: import('node:http').Server;
let port = 0;

test.beforeAll(async () => {
  fixtures = await startFixtureServer(0);
  port = (fixtures.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { mode: 'manual' });
  const now = Date.now();
  const rules = Array.from({ length: 20 }, (_, i) => ({
    id: `r${i}`,
    site: i % 3 ? `a-very-long-registrable-domain-name-number-${i}.example.co.uk` : `news${i}.test`,
    action: i % 2 ? 'keep' : 'hide',
    sig: `div|${'class-name-that-goes-on-and-on-'.repeat(3)}${i}`,
    shape: 'card',
    path: i % 4 ? undefined : `/section/${'very-long-path-segment/'.repeat(5)}`,
    text: `${'An unusually long excerpt of the corrected item without any spaces_'.repeat(2)}${i}`,
    created: now,
    expires: now + 30 * 864e5,
  }));
  await app.sw.evaluate((rules) => chrome.storage.local.set({ userRules: rules }), rules);
});

test.afterAll(async () => {
  await app?.close();
  fixtures?.close();
});

const WIDTHS = [320, 360, 414, 600, 768, 1024, 1280, 1440, 1920];

for (const [file, min] of [['options.html', 320], ['onboarding.html', 300]] as const) {
  test(`${file}: no sideways overflow from ${min} to 1920 px`, async () => {
    const page = await app.context.newPage();
    const bad: string[] = [];
    for (const w of [min, ...WIDTHS.filter((x) => x > min)]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto(`chrome-extension://${app.extensionId}/${file}${file === 'options.html' ? '#corrections' : ''}`);
      await page.waitForTimeout(250);
      const r = await page.evaluate(() => {
        const de = document.documentElement;
        // The widest element that sticks out of the viewport, for the failure message.
        let worst = '';
        let max = de.clientWidth;
        for (const e of document.querySelectorAll('body *')) {
          const b = e.getBoundingClientRect();
          if (b.width && b.right > max + 1 && getComputedStyle(e).position !== 'fixed') {
            let clipped = false;
            for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
              const ov = getComputedStyle(p).overflowX;
              if (ov !== 'visible' && p.getBoundingClientRect().right <= de.clientWidth + 1) clipped = true;
            }
            if (!clipped) (max = b.right), (worst = `${e.tagName.toLowerCase()}.${(e.className + '').slice(0, 30)} right=${Math.round(b.right)}`);
          }
        }
        return { scroll: de.scrollWidth, client: de.clientWidth, worst };
      });
      if (r.scroll > r.client + 1 || r.worst) bad.push(`${w}px: scrollWidth ${r.scroll} > ${r.client} ${r.worst}`);
    }
    await page.close();
    expect(bad).toEqual([]);
  });
}

test('badge: a scan that hides nothing leaves no "0" on the toolbar', async () => {
  const url = `http://docs.test:${port}/controls/api-ads.html`; // a page with nothing to hide
  const page = await app.context.newPage();
  await page.goto(url, { waitUntil: 'load' });
  const tabId = await tabIdFor(app.sw, url);
  await runOnTab(app.sw, url);
  await waitForQuiet(app.sw, tabId, { quietMs: 800, timeoutMs: 20000 });
  const state = await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'getState' }, { frameId: 0 }), tabId);
  expect(state.hidden).toBe(0);
  expect(await app.sw.evaluate((t) => chrome.action.getBadgeText({ tabId: t }), tabId)).toBe('');
  await page.close();
});

// Tester (Chrome, round 7): at about 500 CSS px (400% zoom) the section navigation clipped its
// last entry ("About" showed as "Ab"). Browser zoom divides the window's width and height in
// CSS px by the zoom, so a window at Z% is laid out like a viewport of (width/Z, height/Z):
// every section must be legible (whole text, inside the window, not clipped by a scroller)
// and reachable (clicking it shows that section) at each size.
const ZOOMED: [number, number, string][] = [
  ...[320, 360, 414, 600, 768, 1024, 1440].map((w) => [w, 800, `${w} px`] as [number, number, string]),
  ...[1, 1.5, 2, 3, 4].flatMap((z) => [
    [Math.round(1280 / z), Math.round(800 / z), `1280×800 window at ${z * 100}%`] as [number, number, string],
    [Math.round(2000 / z), Math.round(1100 / z), `2000×1100 window at ${z * 100}%`] as [number, number, string],
  ]),
];

test('options.html: every section in the navigation is legible and reachable, 320 px up and 100–400% zoom', async () => {
  test.setTimeout(120_000);
  const page = await app.context.newPage();
  const bad: string[] = [];
  for (const [w, hgt, what] of ZOOMED) {
    await page.setViewportSize({ width: w, height: hgt });
    await page.goto(`chrome-extension://${app.extensionId}/options.html`);
    await page.waitForTimeout(150);
    const links = page.locator('nav.sidenav a');
    const n = await links.count();
    expect(n).toBe(7);
    for (let i = 0; i < n; i++) {
      const link = links.nth(i);
      // As the page opens: no scrolling of the page or of the navigation itself, so a strip
      // that only shows its last entry after a sideways scroll fails.
      await page.evaluate(() => scrollTo(0, 0));
      const r = await link.evaluate((a) => {
        const b = a.getBoundingClientRect();
        const de = document.documentElement;
        // Clipped by any scrolling or hidden-overflow ancestor?
        let clippedBy = '';
        for (let p = a.parentElement; p && p !== document.body; p = p.parentElement) {
          const cs = getComputedStyle(p);
          if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
          const pb = p.getBoundingClientRect();
          if (p.scrollLeft || p.scrollTop || b.left < pb.left - 0.5 || b.right > pb.right + 0.5 || b.top < pb.top - 0.5 || b.bottom > pb.bottom + 0.5) clippedBy = p.tagName.toLowerCase();
        }
        return {
          text: (a.textContent ?? '').trim(),
          inside: b.left >= -0.5 && b.right <= de.clientWidth + 0.5 && b.top >= -0.5 && b.bottom <= innerHeight + 0.5,
          whole: a.scrollWidth <= a.clientWidth + 1,
          clippedBy,
          font: parseFloat(getComputedStyle(a).fontSize),
          href: a.getAttribute('href') ?? '',
        };
      });
      if (!r.inside || !r.whole || r.clippedBy || r.font < 12) bad.push(`${what}: “${r.text}” inside=${r.inside} whole=${r.whole} clippedBy=${r.clippedBy || '-'} font=${r.font}`);
      await link.click();
      const shown = await page.evaluate((id) => {
        const s = document.querySelector(id);
        if (!s) return false;
        const b = s.getBoundingClientRect();
        // The section's heading is on screen (a short last section may not reach the top).
        const h = s.querySelector('h2')!.getBoundingClientRect();
        return location.hash === id && h.top >= -1 && h.bottom <= innerHeight + 1 && b.bottom > 0;
      }, r.href);
      if (!shown) bad.push(`${what}: clicking “${r.text}” did not show ${r.href}`);
    }
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (sideways > 1) bad.push(`${what}: page scrolls sideways by ${sideways}px`);
  }
  await page.close();
  expect(bad).toEqual([]);
});
