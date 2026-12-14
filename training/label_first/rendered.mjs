// One headless Chromium, one fresh context and one page at a time. No user
// actions, scrolls, cookies from disk, spoofing, retries, extension or models.
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, appendFileSync, statfsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadavg } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { manifest, hash } from './rendered-input.mjs';
import { siteKey } from '../../.build-src-r11c/src/shared/patterns.ts';

const sunday = process.argv[2] === '--sunday13';
const cutoff = Date.parse(sunday ? '2026-12-13T23:45:00Z' : '2026-12-13T01:54:00Z');
const start = Date.now();
if (start < Date.parse(sunday ? '2026-12-13T07:30:00Z' : '2026-12-12T22:10:00Z') || start >= cutoff - 60000) throw Error('Outside approved pilot window');
const out = 'logs/label-first/' + (sunday ? 'sunday-' : 'rendered-') + start;
const json = (path, data) => writeFileSync(out + '/' + path, JSON.stringify(data, null, 2) + '\n');
const add = (path, data) => appendFileSync(out + '/' + path, JSON.stringify(data) + '\n');
const inputs = sunday ? (await import('./sunday-input.mjs')).sundayManifest() : manifest();
const files = ['training/label_first/rank.mjs', 'training/label_first/extract.mjs', '.build-src-r11c/src/content/discover.ts'];
const hashes = Object.fromEntries(files.map(f => [f, hash(readFileSync(f))]));
if (hashes[files[0]] !== 'a0a487112bfec65cf11b38c46ce2f772d417616ad462d87e0426d8f1f442022c') throw Error('Ranker changed');
const bundle = await build({
  entryPoints: ['training/label_first/rendered-page.mjs'], bundle: true, write: false, metafile: true,
  platform: 'browser', format: 'iife', globalName: 'experiment',
  plugins: [{ name: 'frozen', setup(b) {
    b.onResolve({ filter: /^\.\.\/\.\.\/src\// }, args => ({ path: resolve('.build-src-r11c', args.path.slice(6)) }));
  } }],
});
const modules = Object.keys(bundle.metafile.inputs);
if (!modules.includes(files[2]) || modules.some(s => !/^(\.build-src-r11c\/src|training\/label_first)\//.test(s))) {
  throw Error('Unexpected source tree');
}

function safe() {
  const { bavail, bsize } = statfsSync('.');
  if (bavail * bsize < 17 * 1024 ** 3 || Date.now() >= cutoff - 45000) throw Error('Disk or quiet period stop');
}

// No input from either method. Prefer a compact filled neighbourhood and
// distinct label texts. Reserve one slot for label-like editorial content.
function sample({ labels, boxes, probes, width, height }) {
  const pool = labels.filter(l => {
    const r = boxes[l.id].rect;
    return r.x >= 0 && r.x + r.w <= Math.min(width, 1440) && r.y < Math.min(height, 45000);
  });
  const filled = l => l.chain.some(c => {
    const b = boxes[c.id];
    return b.loaded && b.links && b.rect.w < 860 && b.rect.h <= 820 && b.chars > 10 && b.chars < 500;
  });
  pool.sort((a, b) => Number(filled(b)) - Number(filled(a)));
  const selected = new Set();
  const control = pool.find(l => l.chain.some(c => ['footer', 'nav'].includes(boxes[c.id].tag)));
  if (control) selected.add(control);
  const seen = new Set();
  for (const l of pool) {
    if (!seen.has(l.raw)) selected.add(l);
    seen.add(l.raw);
  }
  for (const l of pool) selected.add(l);
  return [...probes, ...[...selected].slice(0, 6)];
}

async function collect(context, input) {
  const page = await context.newPage();
  const counters = { blockedDocuments: 0, blockedWrites: 0 };
  let mainStatus;
  let requested = false;
  await context.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() !== 'GET' || url.protocol !== 'https:' || url.username || url.password || url.port) {
      counters.blockedWrites++;
      return route.abort();
    }
    if (req.isNavigationRequest() || req.resourceType() === 'document') {
      if (requested || url.href !== input.url || req.frame() !== page.mainFrame()) {
        counters.blockedDocuments++;
        return route.abort();
      }
      requested = true;
      // The sole top document cannot redirect to another page or split.
      try {
        const response = await route.fetch({ maxRedirects: 0, timeout: 12000 });
        mainStatus = response.status();
        if (!response.ok() || !/text\/html/i.test(response.headers()['content-type'] ?? '')) return route.abort();
        return route.fulfill({ response });
      } catch (e) {
        mainStatus = e.message.split('\n')[0].slice(0, 110);
        return route.abort();
      }
    }
    // Permit public assets from CDNs. Restrict data requests to the page's own site.
    const asset = ['image', 'stylesheet', 'font', 'script'].includes(req.resourceType());
    const data = ['fetch', 'xhr'].includes(req.resourceType()) && siteKey(url.hostname) === input.site;
    return (asset || data) ? route.continue() : route.abort();
  });
  await context.routeWebSocket('**/*', ws => ws.close());
  try {
    await page.goto(input.url, { waitUntil: 'domcontentloaded', timeout: 17000 });
  } catch (e) {
    throw Error('navigation ' + (mainStatus ?? '') + ' ' + e.message.split('\n')[0].slice(0, 90));
  }
  await wait(3600);
  if (siteKey(new URL(page.url()).hostname) !== input.site || page.url() !== input.url) throw Error('navigation changed');
  const blocked = await page.evaluate(() => {
    const body = document.body?.innerText?.trim() ?? '';
    if (/captcha|just a moment|access denied|verify (?:that )?you are|request blocked|are you a robot|robot check|unusual traffic|security check|service unavailable|pardon our interruption|attention required|enable javascript and cookies|verify you are human|checking your browser/i.test(document.title + ' ' + body.slice(0, 220))) return 'challenge';
    if (body.length < 120) return 'short or blocked';
    // Skip modal walls rather than dismiss them or capture around them.
    const at = document.elementFromPoint(innerWidth / 2, Math.min(430, innerHeight / 2));
    for (let e = at; e && e !== document.body; e = e.parentElement) {
      const r = e.getBoundingClientRect();
      if (e.matches('dialog,[role=dialog],[aria-modal=true]') ||
          (getComputedStyle(e).position === 'fixed' && r.width > 350 && r.height > 300)) return 'overlay';
    }
    return null;
  });
  if (blocked) throw Error(blocked);
  const cdp = await context.newCDPSession(page);
  const { frameTree } = await cdp.send('Page.getFrameTree');
  const { executionContextId } = await cdp.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id });
  const evaluate = async expression => {
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
      expression, contextId: executionContextId, awaitPromise: true, returnByValue: true, timeout: 8000,
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const data = await evaluate(bundle.outputFiles[0].text + '\nexperiment.snapshot(' + (input.category === 'shop') + ')');
  const selected = sample(data);
  const reviews = [];
  for (const l of selected) {
    const r = data.boxes[l.id].rect;
    const width = Math.min(1240, data.width);
    const height = Math.min(1240, data.height);
    const x = Math.max(0, Math.min(data.width - width, Math.floor(r.x + r.w / 2 - width / 2)));
    const y = Math.max(0, Math.min(data.height - height, Math.floor(r.y + r.h / 2 - height / 2)));
    const clip = { x, y, width, height, scale: 0.75 };
    const token = hash(input.url + '/' + l.id).slice(0, 10);
    const ids = [...new Set(l.chain.flatMap(c => [c.id, ...c.siblings.map(s => s.id)]))];
    const { data: jpeg } = await cdp.send('Page.captureScreenshot', {
      clip, format: 'jpeg', quality: 82, captureBeyondViewport: true,
    });
    const changed = await evaluate('experiment.verify(' + JSON.stringify(ids) + ')');
    writeFileSync(out + '/blind/' + token + '.jpg', Buffer.from(jpeg, 'base64'));
    reviews.push({ token, clip, id: l.id, raw: l.raw, chain: l.chain, changed,
      boxes: Object.fromEntries(ids.map(id => [id, data.boxes[id]])) });
  }
  if (page.url() !== input.url) throw Error('page changed during capture');
  json('paired/' + input.index + '.json', data);
  for (const review of reviews) {
    json('blind/' + review.token + '.json', review);
    add('key.jsonl', { token: review.token, index: input.index, id: review.id });
  }
  return { labels: data.labels.length, total: data.totalLabels, crops: reviews.length, probes: data.probes.length, ...counters };
}

safe();
mkdirSync(out + '/blind', { recursive: true });
mkdirSync(out + '/paired');
json('manifest.json', { ...inputs, hashes: { ...inputs.hashes, ...hashes }, modules, start: new Date(start) });
console.log(out);
const browser = await chromium.launch({ headless: true });
try {
  let held = false;
  const blockedSites = new Set();
  for (const input of inputs.pages) {
    safe();
    if (blockedSites.has(input.site)) continue;
    if (loadavg()[0] >= 26) held = true;
    while (held && loadavg()[0] >= 14) { await wait(10000); safe(); }
    held = false;
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 2800 }, serviceWorkers: 'block', acceptDownloads: false });
    const row = { ...input, started: new Date() };
    let timer;
    try {
      const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('page deadline')), 35000); });
      Object.assign(row, await Promise.race([collect(ctx, input), limit]));
    } catch (error) {
      row.skip = error.message.slice(0, 200);
      if (/challenge|navigation (401|403|429)/.test(row.skip)) blockedSites.add(input.site);
    } finally {
      clearTimeout(timer);
      await ctx.close();
    }
    row.ms = Date.now() - row.started;
    add('pages.jsonl', row);
    console.log(input.index, row.skip ?? [row.labels, row.crops], row.ms);
  }
} finally {
  await browser.close();
}
