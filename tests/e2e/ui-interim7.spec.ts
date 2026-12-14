import { execFileSync } from 'node:child_process';
// Interim review 7 (Fable, reviews/fable-interim7/report.md), items for the extension pages and
// the install identity:
//  - H5: the same build loaded from another folder, in the same profile, has the same id and
//    keeps its storage (a fixed manifest key);
//  - M11 + L10: the site-rule editor says what it does (`*`, moves, non-sites, pasted lists,
//    duplicates, Unicode names, whole endings) and the tester says "not a web address";
//  - M9: at 360 px the corrections list stacks and its text has two lines;
//  - L3: model descriptions are not bold; mode-card descriptions start at the same height;
//  - L4 + L5: Manual before Automatic; the welcome page says Winnow is running, ticks step 1 on
//    Finish, and does not number "Advanced";
//  - L6: Settings → Advanced in plain words; server-only fields only with a server.
// Headless, throwaway profiles. Run against another build with WINNOW_DIST=<dir>.
import { test, expect, chromium, type Page, type Worker, type BrowserContext } from '@playwright/test';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { configure, DIST, launchWithExtension } from '../harness.mjs';

const BASE = { schema: 2, mode: 'auto', alwaysRun: [], neverRun: [], highlightOnly: false, debug: false, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } };

test.describe('H5: a fixed identity', () => {
  test('the same build from another folder, same profile: same extension id, and a saved site rule is still there', async () => {
    const work = await mkdtemp(path.join(os.tmpdir(), 'winnow-idtest-'));
    const profile = path.join(work, 'profile');
    const folderA = path.join(work, 'Winnow');
    const folderB = path.join(work, 'Downloads', 'winnow-new');
    await cp(DIST, folderA, { recursive: true });
    await cp(DIST, folderB, { recursive: true });
    // A frozen build is read-only: the copies must be removable.
    execFileSync('chmod', ['-R', 'u+w', work]);
    const launch = async (dir: string) => {
      const context = await chromium.launchPersistentContext(profile, {
        channel: 'chromium',
        headless: true,
        args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, '--no-first-run', '--disable-gpu', '--log-level=3'],
      });
      let [sw] = context.serviceWorkers();
      if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 20000 });
      return { context, sw, id: new URL(sw.url()).host };
    };
    try {
      const a = await launch(folderA);
      await a.sw.evaluate(async () => {
        const cur = (await chrome.storage.local.get('settings')).settings ?? {};
        await chrome.storage.local.set({ settings: { ...cur, onboarded: true, neverRun: ['example.com'] } });
      });
      await new Promise((r) => setTimeout(r, 300));
      await a.context.close();

      const b = await launch(folderB);
      const settings = await b.sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings ?? null);
      const pages = b.context.pages().map((p) => p.url());
      await b.context.close();
      expect(b.id).toBe(a.id);
      // The id the manifest's public key gives (README, CHANGELOG), whatever the folder.
      expect(a.id).toBe('gofhddekmpdgflakndkbebffoohlkhph');
      expect(settings?.neverRun).toEqual(['example.com']);
      // The welcome page does not open again: Winnow knows it was set up.
      expect(pages.some((u) => u.includes('onboarding.html'))).toBe(false);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });
});

test.describe('extension pages', () => {
  let app: { context: BrowserContext; sw: Worker; extensionId: string; close: () => Promise<void> };
  test.beforeAll(async () => {
    app = await launchWithExtension({ headless: true });
    await configure(app.sw, BASE, '');
  });
  test.afterAll(async () => {
    await app?.close();
  });

  async function settingsPage(width = 1100): Promise<Page> {
    const page = await app.context.newPage();
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`chrome-extension://${app.extensionId}/options.html`);
    await page.waitForSelector('#always-list .chips > *');
    return page;
  }
  const stored = () => app.sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings as { alwaysRun: string[]; neverRun: string[] });
  async function addTo(page: Page, list: 'always' | 'never', text: string): Promise<string> {
    await page.fill(`#${list}-input`, text);
    await page.press(`#${list}-input`, 'Enter');
    await page.waitForTimeout(350);
    return (await page.locator(`#${list}-err`).textContent()) ?? '';
  }

  test('M11: the site-rule editor says what it does with each entry', async () => {
    await configure(app.sw, BASE, '');
    const page = await settingsPage();
    // `*` asks first; declining adds nothing and says so.
    const asked: string[] = [];
    page.once('dialog', (d) => {
      asked.push(d.message());
      void d.dismiss();
    });
    expect(await addTo(page, 'never', '*')).toMatch(/“\*” was not added/);
    expect(asked[0]).toMatch(/matches every site, so Winnow would be switched off everywhere/);
    expect((await stored()).neverRun).toEqual([]);

    // A move between lists is said.
    await addTo(page, 'always', 'example.com');
    expect(await addTo(page, 'never', 'example.com')).toMatch(/Moved example\.com from “Always run on” to this list/);
    expect((await stored()).alwaysRun).toEqual([]);
    expect((await stored()).neverRun).toEqual(['example.com']);

    // Not websites: refused in plain words, nothing saved.
    expect(await addTo(page, 'never', 'chrome://extensions')).toMatch(/browser page, not a website/);
    expect(await addTo(page, 'never', 'mailto:a@b.c')).toMatch(/email address, not a website/);
    expect(await addTo(page, 'never', 'not a url')).toMatch(/not a web address/);
    expect((await stored()).neverRun).toEqual(['example.com']);

    // A pasted list; a duplicate in another case; a whole ending.
    expect(await addTo(page, 'always', 'news.example.org, shop.example.net')).toMatch(/Added news\.example\.org, shop\.example\.net/);
    expect(await addTo(page, 'never', 'EXAMPLE.com')).toMatch(/example\.com is already on this list/);
    expect(await addTo(page, 'never', 'co.uk')).toMatch(/co\.uk on its own covers every site/);

    // International names: shown as typed, stored for the matcher.
    await addTo(page, 'always', 'münchen.de');
    await expect(page.locator('#always-list .chip', { hasText: 'münchen.de' })).toHaveCount(1);
    expect(await page.locator('#always-list .chips').textContent()).not.toContain('xn--');
    expect((await stored()).alwaysRun).toContain('xn--mnchen-3ya.de');

    // One vocabulary: "name part".
    expect(await addTo(page, 'always', 'a..b')).toMatch(/name part/);
    expect(await page.locator('#sites').textContent()).not.toMatch(/\blabel\b/i);

    // L10: the tester.
    for (const raw of ['not a url', 'mailto:a@b.c']) {
      await page.fill('#tester-input', raw);
      await expect(page.locator('#tester-out')).toHaveText(/not a (web address|website)/);
    }
    await page.close();
  });

  test('L3: model descriptions are not bold, and mode-card descriptions start at the same height', async () => {
    const page = await settingsPage();
    for (const w of await page.locator('.choice small').evaluateAll((els) => els.map((e) => getComputedStyle(e).fontWeight))) expect(Number(w)).toBe(400);
    const tops = await page.locator('#behaviour .radio-card > span').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
    expect(tops.length).toBe(2);
    expect(Math.abs(tops[0]! - tops[1]!)).toBeLessThanOrEqual(1);
    await page.close();
  });

  test('L4 + L5: Manual comes first; the welcome page says Winnow is running, ticks step 1 on Finish, does not number Advanced', async () => {
    const settings = await settingsPage();
    expect(await settings.locator('#behaviour input[name=mode]').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(['manual', 'auto']);
    await settings.close();
    const page = await app.context.newPage();
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(`chrome-extension://${app.extensionId}/onboarding.html`);
    expect(await page.locator('input[name=ob-mode]').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(['manual', 'auto']);
    await expect(page.locator('#step-mode')).toContainText('Winnow is already running in Automatic mode');
    expect(await page.locator('#ob-advanced').evaluate((e) => getComputedStyle(e, '::before').content)).toMatch(/^(none|normal)$/);
    // "Using a different browser?" has room above it.
    const gap = await page.evaluate(() => document.querySelector('#pin-other')!.getBoundingClientRect().top - document.querySelector('#pin-here')!.getBoundingClientRect().bottom);
    expect(gap).toBeGreaterThanOrEqual(8);
    await page.click('#ob-done');
    await expect(page.locator('#step-mode')).toHaveClass(/\bdone\b/);
    await expect(page.locator('#step-try')).toHaveClass(/\bdone\b/);
    await page.close();
  });

  test('L6: Settings → Advanced in plain words; the server-only fields show only with a server', async () => {
    await configure(app.sw, BASE, '');
    const page = await settingsPage();
    const adv = page.locator('#advanced');
    await expect(adv).not.toContainText('latency percentiles');
    await expect(adv).toContainText('Winnow looks at a page in parts');
    await expect(page.locator('#batch')).toBeHidden();
    await expect(page.locator('#timeout')).toBeHidden();
    await page.check('input[name=backend][value=server]', { force: true });
    await expect(page.locator('#batch')).toBeVisible();
    await expect(page.locator('#timeout')).toBeVisible();
    await expect(adv).toContainText('Model server only');
    await page.close();
    await configure(app.sw, BASE, '');
  });
});

test.describe('M9: corrections at 360 px', () => {
  test('a correction’s pill, text and Remove stack, and the text has two lines', async () => {
    // A fresh browser, the corrections written before anything reads them.
    const app = await launchWithExtension({ headless: true });
    try {
      await configure(app.sw, BASE, '');
      await app.sw.evaluate(async () => {
        const now = Date.now();
        const rule = (i: number, site: string, text: string) => ({ id: `r${i}`, site, action: i === 1 ? 'keep' : 'hide', sig: `s${i}`, shape: 'div', path: `div.x${i}`, text, created: now, expires: now + 180 * 86400_000 });
        await chrome.storage.local.set({
          userRules: [
            rule(1, 'dailyherald.test', 'ADVERTISEMENT Harbour town votes to restore the old ferry crossing'),
            rule(2, 'dailyherald.test', 'Harbour town votes to restore the old ferry crossing after twenty years'),
            rule(3, 'marketsquare.test', 'Price Under £20 £20 – £50 £50 – £100 Over £100 Brand Halden'),
          ],
        });
      });
      const page = await app.context.newPage();
      await page.setViewportSize({ width: 360, height: 900 });
      await page.goto(`chrome-extension://${app.extensionId}/options.html`);
      const row = page.locator('#rules-list li').first();
      await expect(row.locator('.pill')).toBeVisible();
      const box = async (sel: string) => (await row.locator(sel).boundingBox())!;
      const pill = await box('.pill');
      const text = await box('.grow > span');
      const btn = await box('button');
      expect(text.y).toBeGreaterThanOrEqual(pill.y + pill.height - 1);
      expect(btn.y).toBeGreaterThanOrEqual(text.y + text.height - 1);
      expect(text.width).toBeGreaterThan(220);
      const lh = await row.locator('.grow > span').evaluate((e) => parseFloat(getComputedStyle(e).lineHeight) || 18);
      expect(text.height).toBeGreaterThan(lh * 1.5);
    } finally {
      await app.close();
    }
  });
});
