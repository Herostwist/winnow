// Shared helpers for the round-10 interface tests (pages: fixtures/ui10). Headless, throwaway profiles.
import type { Page } from '@playwright/test';
import { configure, launchWithExtension } from '../harness.mjs';
import { BASE, sleep, type App } from './interim7c-helpers.ts';
// @ts-expect-error plain JS module without types
import { serve } from '../../fixtures/ui10/server.mjs';
export * from './interim7c-helpers.ts';

export async function setup10(mode: 'manual' | 'auto' = 'manual', pages: Record<string, string> = {}) {
  const sv = (await serve(pages)) as { port: number; close: () => void };
  const app = (await launchWithExtension({ headless: true })) as App;
  await configure(app.sw, { ...BASE, mode }, '');
  return { app, port: sv.port, close: async () => { await app.close(); sv.close(); } };
}

/** Where an element is drawn, open shadow roots included; null when it is not. */
export const rect = (page: Page, sel: string) => page.evaluate((sel) => {
  const find = (root: Document | ShadowRoot): Element | null => {
    const e = root.querySelector(sel);
    if (e) return e;
    for (const h of root.querySelectorAll('*')) if (h.shadowRoot) { const f = find(h.shadowRoot); if (f) return f; }
    return null;
  };
  const e = find(document);
  if (!e || !e.checkVisibility({ visibilityProperty: true })) return null;
  const r = e.getBoundingClientRect();
  return r.width && r.height ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
}, sel);

/**
 * The page works by the reader's measures, with real input: a wheel and Page Down move the text,
 * a click on a button in the text lands, nothing dims, blurs or disables the text. A list of
 * what is wrong (empty: it works).
 */
export async function wrongs(page: Page): Promise<string[]> {
  const bad: string[] = [];
  const top = () => page.evaluate(() => document.querySelector('h1')!.getBoundingClientRect().top);
  const move = async (what: string, act: () => Promise<unknown>) => {
    const a = await top();
    await act();
    await sleep(350);
    if (Math.abs((await top()) - a) < 20) bad.push(`${what} does not scroll`);
  };
  await page.mouse.move(400, 330);
  await move('wheel', () => page.mouse.wheel(0, 240));
  await move('Page Down', () => page.keyboard.press('PageDown'));
  const b = await page.evaluate(() => {
    for (const e of document.querySelectorAll('.tick')) {
      const r = e.getBoundingClientRect();
      if (r.top > 60 && r.bottom < innerHeight - 120) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return null;
  });
  if (!b) bad.push('no button of the text in view');
  else {
    const n = await page.evaluate(() => (window as unknown as { __ticks: number }).__ticks);
    await page.mouse.click(b.x, b.y);
    if ((await page.evaluate(() => (window as unknown as { __ticks: number }).__ticks)) !== n + 1) bad.push('a click does not land');
  }
  bad.push(...await page.evaluate(() => {
    const out: string[] = [];
    const s = document.getElementById('story')!;
    for (let a: Element | null = s; a; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.filter !== 'none') out.push('blurred');
      if (Number(cs.opacity) < 1) out.push('faded');
      if (a.hasAttribute('inert')) out.push('inert');
      if (a.getAttribute('aria-hidden') === 'true') out.push('hidden from screen readers');
      if (cs.touchAction === 'none') out.push('touch off');
    }
    const layers = (root: Document | ShadowRoot) => {
      for (const e of root.querySelectorAll('*')) {
        if (e.shadowRoot) layers(e.shadowRoot);
        const cs = getComputedStyle(e);
        const r = e.getBoundingClientRect();
        if (e.tagName === 'WINNOW-OVERLAY' || e.tagName === 'CANVAS' || cs.display === 'none' || !/fixed|absolute/.test(cs.position)) continue;
        if (r.width >= innerWidth * 0.9 && r.bottom >= innerHeight * 0.9 && r.top <= 10 && (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backdropFilter !== 'none')) out.push(`dimmed by #${e.id}`);
      }
    };
    layers(document);
    return out;
  }));
  return bad;
}

export const reset10 = (app: App) => app.sw.evaluate(() => chrome.storage.local.set({ userRules: [], toldRules: [], appliedRules: {} }));
