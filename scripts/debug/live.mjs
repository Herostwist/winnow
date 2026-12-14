#!/usr/bin/env node
// Development aid: open one real page headless with a build in debug mode (automatic), scroll
// it, and print discovery traces and every region's decision.
//   WINNOW_DIST=.build-x node scripts/debug/live.mjs <url> [grep]
//   SNAP=<file.html>   serve this saved copy for the URL instead of fetching it (other resources load normally)
//   SAVE=<file.html>   save the rendered page (scripts kept) after scrolling
//   EXTRA=<selector>   also print the trace attributes of elements matching the selector
// A URL on a .test host (http://www.site.test/real7/page.html) is served by the fixture server.
// Headless, throwaway profile, realistic identity. Never signs in or submits anything.
import fs from 'node:fs';
import { configure, launchWithExtension, tabIdFor, waitForQuiet } from '../../tests/harness.mjs';
import { startFixtureServer } from '../../fixtures/server.mjs';
let [url, grep] = process.argv.slice(2);
const fixture = /\.test(?:[:/]|$)/.test(new URL(url).hostname + '/');
let server = null;
if (fixture) {
  server = await startFixtureServer(0);
  const u = new URL(url);
  u.port = String(server.address().port);
  url = u.href;
}
const app = await launchWithExtension({ headless: true, dist: process.env.WINNOW_DIST, realistic: !fixture, mapAll: fixture });
await configure(app.sw, { schema: 2, mode: process.env.MODE ?? 'auto', alwaysRun: [], neverRun: [], highlightOnly: false, debug: true, threshold: 0.7, labelLog: false, migrated: null, backend: { kind: 'builtin', hybrid: false } }, '');
const page = await app.context.newPage();
if (process.env.SNAP) {
  const body = fs.readFileSync(process.env.SNAP, 'utf8');
  await page.route((u) => u.href === url, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body }));
}
await page.setViewportSize({ width: 1360, height: 900 });
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch((e) => console.log('goto', String(e).slice(0, 80)));
await page.waitForTimeout(6000);
for (let y = 0; y < 9000; y += 600) {
  await page.evaluate((y) => scrollTo(0, y), y);
  await page.waitForTimeout(350);
}
await page.waitForTimeout(2000);
if (process.env.SAVE) fs.writeFileSync(process.env.SAVE, await page.content());
const tabId = await tabIdFor(app.sw, url).catch(() => null);
if (tabId != null) await waitForQuiet(app.sw, tabId, { quietMs: 1500, timeoutMs: 25000 }).catch(() => {});
const why = await page.evaluate((g) => [...document.querySelectorAll('[data-winnow-why]')].map((e) => `${e.tagName} ${(e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30)} :: ${e.getAttribute('data-winnow-why')}`).filter((s) => !g || new RegExp(g, 'i').test(s)), grep);
console.log('TRACES', why.length);
for (const w of why.slice(0, 400)) console.log('  ', w.slice(0, 300));
if (process.env.EXTRA) console.log('EXTRA', JSON.stringify(await page.evaluate((sel) => [...document.querySelectorAll(sel)].map((e) => [String(e.className).slice(0, 40), (e.textContent || '').trim().slice(0, 30), e.getAttribute('data-winnow-why'), e.getAttribute('data-winnow-cand'), e.getAttribute('data-winnow')]), process.env.EXTRA)));
const dump = tabId != null ? await app.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }), tabId).catch(() => null) : null;
for (const r of dump ?? []) {
  const d = r.desc ?? {};
  const s = JSON.stringify({ kind: d.kind, w: Math.round(d.w), h: Math.round(d.h), text: (d.text || '').slice(0, 60), label: d.label?.text, gl: d.facts?.gateLabel?.text, gate: d.facts?.gate && +d.facts.gate.toFixed(3), drop: d.facts?.labelDrop, fr: d.frame?.host, dec: r.decision && `${r.decision.action}/${r.decision.rule}: ${r.decision.reason}`, unit: r.unitTrace });
  if (!grep || new RegExp(grep, 'i').test(s)) console.log(s.slice(0, 420));
}
await app.close();
server?.close();
