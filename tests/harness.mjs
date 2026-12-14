// Launch Playwright's Chromium with the unpacked extension from dist/.
// Shared by the e2e suite and `npm run eval`. Never touches the user's real browser profiles.
import { chromium } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const DIST = process.env.WINNOW_DIST ? path.resolve(process.env.WINNOW_DIST) : path.join(root, 'dist');

/**
 * `mapAll`: resolve every host name to 127.0.0.1 (the third-party pages use real-looking
 * hosts such as tpc.googlesyndication.com). Otherwise only *.test is mapped.
 */
export async function launchWithExtension({ headless = true, mapAll = false, dist = DIST, realistic = false, offline = false } = {}) {
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'winnow-pw-'));
  // `realistic` (the real-page measurement tools): load pages the way a person's browser gets
  // them. Search engines and shops serve fewer or no paid units to a browser that announces
  // automation, so the automation switch is left off and the locale, time zone and languages
  // are those of an ordinary desktop browser (WINNOW_LOCALE / WINNOW_TZ override them). It is
  // still Playwright's own Chromium with a throwaway profile.
  // Always headless here unless a caller insists: a headed window steals focus on macOS.
  const locale = process.env.WINNOW_LOCALE ?? 'en-GB';
  const ua = realistic ? await realisticUserAgent() : null;
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless,
    offline,
    viewport: { width: 1360, height: 900 },
    ...(realistic
      ? {
          locale,
          timezoneId: process.env.WINNOW_TZ ?? 'Europe/London',
          deviceScaleFactor: 2,
          userAgent: ua.userAgent,
          ignoreDefaultArgs: ['--enable-automation'],
          extraHTTPHeaders: { 'Accept-Language': `${locale},${locale.split('-')[0]};q=0.9` },
        }
      : {}),
    args: [
      `--disable-extensions-except=${dist}`,
      `--load-extension=${dist}`,
      `--host-resolver-rules=MAP ${mapAll ? '*' : '*.test'} 127.0.0.1`,
      '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable',
      '--no-first-run',
      ...(realistic ? ['--disable-blink-features=AutomationControlled'] : ['--disable-gpu']),
      '--log-level=3',
    ],
  });
  if (realistic) {
    // The same browser identity in the client hints (navigator.userAgentData) as in the
    // user-agent string, for every page this context opens.
    const meta = ua.metadata;
    const apply = async (page) => {
      try {
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setUserAgentOverride', { userAgent: ua.userAgent, acceptLanguage: `${locale},${locale.split('-')[0]}`, userAgentMetadata: meta });
      } catch {
        /* page closed meanwhile */
      }
    };
    context.on('page', apply);
    for (const p of context.pages()) await apply(p);
  }
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 20000 });
  const extensionId = new URL(sw.url()).host;
  // Close the onboarding tab opened on install.
  await new Promise((r) => setTimeout(r, 500));
  for (const p of context.pages()) if (p.url().includes('onboarding.html')) await p.close();
  return {
    context,
    sw,
    extensionId,
    async close() {
      await context.close();
      await rm(userDataDir, { recursive: true, force: true });
    },
  };
}

/**
 * A normal desktop Chrome identity for this Chromium build: the version Playwright ships, with
 * no "HeadlessChrome" in it, and matching client-hint brands.
 */
async function realisticUserAgent() {
  const v = chromium.executablePath() && (await chromiumVersion());
  const major = v.split('.')[0];
  return {
    userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`,
    metadata: {
      brands: [
        { brand: 'Chromium', version: major },
        { brand: 'Google Chrome', version: major },
        { brand: 'Not_A Brand', version: '24' },
      ],
      fullVersionList: [
        { brand: 'Chromium', version: v },
        { brand: 'Google Chrome', version: v },
        { brand: 'Not_A Brand', version: '24.0.0.0' },
      ],
      fullVersion: v,
      platform: 'macOS',
      platformVersion: '15.5.0',
      architecture: 'arm',
      model: '',
      mobile: false,
      bitness: '64',
    },
  };
}

let cachedVersion = null;
async function chromiumVersion() {
  if (cachedVersion) return cachedVersion;
  const b = await chromium.launch({ headless: true });
  cachedVersion = b.version();
  await b.close();
  return cachedVersion;
}

/** Write settings (merged over defaults) and optionally the API key, through the extension's own storage. */
export async function configure(sw, patch, apiKey) {
  await sw.evaluate(
    async ({ patch, apiKey }) => {
      const cur = (await chrome.storage.local.get('settings')).settings ?? {};
      const next = { ...cur, ...patch, onboarded: true };
      if (patch.backend) next.backend = { kind: 'server', ...(cur.backend ?? {}), ...patch.backend, server: { ...(cur.backend?.server ?? {}), ...patch.backend.server } };
      await chrome.storage.local.set({ settings: next });
      if (apiKey !== undefined) await chrome.storage.local.set({ secrets: { apiKey } });
    },
    { patch, apiKey },
  );
  await new Promise((r) => setTimeout(r, 150));
}

/** Equivalent of pressing "Hide ads" for the tab showing `url`. */
export async function runOnTab(sw, url) {
  return runOnTabId(sw, await tabIdFor(sw, url));
}

export async function runOnTabId(sw, tabId) {
  if (tabId < 0) return false;
  return sw.evaluate(async id => {
    // Match the toolbar's runTab command, including any child frames.
    await chrome.tabs.sendMessage(id, { type: 'run' });
    return true;
  }, tabId);
}

export async function tabIdFor(sw, url) {
  return sw.evaluate(async url => {
    const tabs = await chrome.tabs.query({});
    const exact = tabs.filter(t => t.url === url);
    const matches = exact.length ? exact : tabs.filter(t => t.url?.startsWith(url));
    return matches.length === 1 ? matches[0].id : -1;
  }, url);
}

// Concurrent measurements can share a landing URL. Check the top document
// against the Playwright page before scrolling, then keep that same tab ID
// even if the site updates its address. Skip ambiguous documents.
export async function tabIdForPage(sw, page) {
  const url = page.url();
  const start = await page.evaluate(() => performance.timeOrigin);
  return sw.evaluate(async ({url, start}) => {
    const matches = (await chrome.tabs.query({})).filter(t => t.url === url);
    const ids = await Promise.all(matches.map(async ({id}) => {
      const result = await chrome.scripting.executeScript({
        target: { tabId: id, frameIds: [0] },
        func: () => performance.timeOrigin,
      }).catch(() => []);
      return result[0]?.result === start ? id : null;
    }));
    const known = ids.filter(id => id !== null);
    return known.length === 1 ? known[0] : -1;
  }, {url, start});
}

/** Scroll the page top→bottom→top in steps so lazy content and IntersectionObservers fire. */
export async function scrollThrough(page, stepMs = 250) {
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  const vh = page.viewportSize()?.height ?? 900;
  for (let y = 0; y < h; y += Math.round(vh * 0.8)) {
    await page.evaluate((y) => window.scrollTo(0, y), y);
    await page.waitForTimeout(stepMs);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
}

/** Wait until the content script reports no pending work for `quietMs`. */
export async function waitForQuiet(sw, tabId, { quietMs = 1200, timeoutMs = 120000 } = {}) {
  const start = Date.now();
  let quietSince = 0;
  let last = '';
  while (Date.now() - start < timeoutMs) {
    const s = await sw.evaluate(async (tabId) => {
      return chrome.tabs.sendMessage(tabId, { type: 'getState' }, { frameId: 0 }).catch(() => null);
    }, tabId);
    const sig = JSON.stringify(s);
    const busy = !s || s.phase === 'scanning';
    if (!busy && sig === last) {
      if (!quietSince) quietSince = Date.now();
      if (Date.now() - quietSince >= quietMs) return s;
    } else {
      quietSince = 0;
    }
    last = sig;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('timed out waiting for the page to settle');
}
