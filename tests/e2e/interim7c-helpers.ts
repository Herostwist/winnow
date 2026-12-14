// Shared helpers for the round-9 tests of the third interim review (reviews/fable-interim7c).
// Pages: fixtures/interim7c/pages (the reviewer's pages, copied), served by
// fixtures/interim7c/server.mjs with {{PORT}} filled in. Headless, throwaway profiles. Run
// against a build with WINNOW_DIST=<dir>.
import type { BrowserContext, CDPSession, Page, Worker } from '@playwright/test';
import { configure, launchWithExtension, tabIdFor } from '../harness.mjs';
// @ts-expect-error plain JS module without types
import { serve } from '../../fixtures/interim7c/server.mjs';

export const BASE = { schema: 2, mode: 'manual', alwaysRun: [], neverRun: [], highlightOnly: false, debug: false, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } };

export interface App {
  context: BrowserContext;
  sw: Worker;
  extensionId: string;
  close: () => Promise<void>;
}

export async function setup(mode: 'manual' | 'auto' = 'manual'): Promise<{ app: App; port: number; close: () => Promise<void> }> {
  const sv = await serve();
  const app = (await launchWithExtension({ headless: true })) as App;
  await configure(app.sw, { ...BASE, mode }, '');
  return {
    app,
    port: sv.port as number,
    close: async () => {
      await app.close();
      sv.close();
    },
  };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const msg = (app: App, tabId: number, m: unknown) => app.sw.evaluate(({ tabId, m }) => chrome.tabs.sendMessage(tabId, m, { frameId: 0 }).catch((e) => ({ err: String(e) })), { tabId, m });
export const pick = (app: App, tabId: number) => msg(app, tabId, { type: 'pick' }) as Promise<{ ok?: boolean }>;
export const getState = (app: App, tabId: number) => msg(app, tabId, { type: 'getState' }) as Promise<{ phase: string; hidden: number; byYou?: number; judged: number; candidates: number; unsure?: number }>;
export const hideRules = (app: App) => app.sw.evaluate(async () => ((await chrome.storage.local.get('userRules')).userRules ?? []).filter((r: { action: string }) => r.action === 'hide')) as Promise<{ id: string; path: string; text: string }[]>;
export const clearRules = (app: App) => app.sw.evaluate(() => chrome.storage.local.set({ userRules: [], toldRules: [] }));

export async function open(app: App, url: string, width = 1360, height = 900): Promise<{ page: Page; tabId: number; cdp: CDPSession }> {
  const page = await app.context.newPage();
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: 'load' });
  await page.bringToFront();
  const cdp = await app.context.newCDPSession(page);
  return { page, tabId: await tabIdFor(app.sw, url), cdp };
}

/** The element is drawn: no ancestor hides it and it has a box. */
export const shown = (page: Page, sel: string) =>
  page.evaluate((sel) => {
    const e = document.querySelector(sel);
    if (!e) return false;
    for (let a: Element | null = e; a; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    }
    return e.getClientRects().length > 0;
  }, sel);

/** Winnow's notice text, if one is showing (read from its closed shadow root through CDP). */
export async function notice(cdp: CDPSession): Promise<string> {
  return (await ui(cdp)).toast;
}

/** Winnow's own nodes (closed shadow roots), read through the DevTools protocol. */
export async function ui(cdp: CDPSession): Promise<{ picker: null | { label: string; note: string; text: string; pos: Record<string, { x: number; y: number; w: number; h: number }> }; toast: string }> {
  const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as { root: Node7 };
  const hosts: Node7[] = [];
  const walk = (n: Node7) => {
    if (n.nodeName === 'WINNOW-OVERLAY') hosts.push(n);
    for (const c of n.children ?? []) walk(c);
    for (const s of n.shadowRoots ?? []) walk(s);
  };
  walk(root);
  const strip = (h: string) => h.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/\s+/g, ' ').trim();
  const res: Awaited<ReturnType<typeof ui>> = { picker: null, toast: '' };
  for (const h of hosts) {
    const sr = h.shadowRoots?.[0];
    if (!sr) continue;
    const { outerHTML } = (await cdp.send('DOM.getOuterHTML', { nodeId: sr.nodeId }).catch(() => ({ outerHTML: '' }))) as { outerHTML: string };
    if (/class="bar/.test(outerHTML)) {
      const pos: Record<string, { x: number; y: number; w: number; h: number }> = {};
      const w = async (x: Node7) => {
        if (x.nodeName === 'BUTTON') {
          const name = (x.children ?? []).map((c) => c.nodeValue ?? '').join('');
          const m = (await cdp.send('DOM.getBoxModel', { nodeId: x.nodeId }).catch(() => null)) as { model: { border: number[] } } | null;
          if (m) {
            const q = m.model.border;
            pos[name] = { x: (q[0]! + q[2]!) / 2, y: (q[1]! + q[5]!) / 2, w: q[2]! - q[0]!, h: q[5]! - q[1]! };
          }
        }
        for (const c of x.children ?? []) await w(c);
      };
      await w(sr);
      res.picker = {
        label: /class="label"[^>]*>([^<]*)</.exec(outerHTML)?.[1] ?? '',
        note: /class="note"[^>]*>([^<]*)</.exec(outerHTML)?.[1] ?? '',
        text: strip(outerHTML),
        pos,
      };
    } else if ((h.attributes ?? []).includes('data-winnow-toast')) {
      res.toast = /class="t[^"]*\bon\b/.test(outerHTML) ? strip(outerHTML) : '';
    }
  }
  return res;
}
interface Node7 {
  nodeId: number;
  nodeName: string;
  nodeValue?: string;
  attributes?: string[];
  children?: Node7[];
  shadowRoots?: Node7[];
}

/** Can the reader use the page: a wheel scrolls it (the window or the wrapper that scrolls it), a link click lands. */
export async function usable(page: Page, link = '#probe'): Promise<{ scrolls: boolean; clicks: boolean; covered: string }> {
  const pos = () => page.evaluate(() => {
    let y = scrollY;
    for (const e of document.querySelectorAll('body *')) if (e.scrollTop > 0) y += e.scrollTop;
    return y;
  });
  const y0 = await pos();
  await page.mouse.move(120, 300);
  await page.mouse.wheel(0, 300);
  await sleep(300);
  const y1 = await pos();
  await page.mouse.wheel(0, -1000);
  await sleep(250);
  await page.evaluate(() => {
    scrollTo(0, 0);
    for (const e of document.querySelectorAll('body *')) if (e.scrollTop > 0) e.scrollTop = 0;
  });
  const pr = (await page.locator(link).boundingBox())!;
  const c0 = await page.evaluate(() => (window as unknown as { __clicks: number }).__clicks ?? 0);
  await page.mouse.click(pr.x + 5, pr.y + pr.height / 2);
  await sleep(100);
  const c1 = await page.evaluate(() => (window as unknown as { __clicks: number }).__clicks ?? 0);
  const covered = await page.evaluate(() => {
    const e = document.elementFromPoint(120, 300);
    return e ? `${e.tagName.toLowerCase()}#${e.id}` : '';
  });
  return { scrolls: y1 > y0, clicks: c1 > c0, covered };
}
