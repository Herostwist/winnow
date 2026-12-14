// Reviewer-3's adversarial pages (fixtures/thirdparty3, copied from their review with their
// runner, adapted to this repository's harness). Usage:
//   WINNOW_DIST=<build> node scripts/adv3.mjs [--debug] [--mode auto|manual] [--only a,b] [--out results.json]
// Headless only. Results go to eval-results/adv3-<mode>.json, screenshots to eval-results/adv3-shots/.
// Loads each page in Playwright's Chromium with the extension at shipped defaults (plus debug
// when --debug, which only adds attributes and allows a region dump), waits for the scan to
// settle, and scores every hidden element against gt marks.
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../fixtures/thirdparty3/server.mjs';
import { launchWithExtension, configure, runOnTab, tabIdFor, waitForQuiet, scrollThrough } from '../tests/harness.mjs';

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'eval-results');

const args = process.argv.slice(2);
const flag = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i < 0 ? d : args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true;
};
const DEBUG = !!flag('debug', false);
const MODE = flag('mode', 'auto');
const ONLY = flag('only', '') ? String(flag('only')).split(',') : null;
const OUT = flag('out', `adv3-${MODE}${DEBUG ? '-debug' : ''}.json`);
const SHOTS = path.join(here, 'adv3-shots');
await mkdir(SHOTS, { recursive: true });

export const PAGES = [
  ['people', 'allotment.test', '/any/people.html'],
  ['tradepress', 'adbrief.test', '/any/tradepress.html'],
  ['ratecard', 'harbourgazette.test', '/any/ratecard.html'],
  ['oss', 'larkspur.test', '/any/oss.html'],
  ['shop', 'fernbank.test', '/any/shop.html'],
  ['search', 'seekr.test', '/any/search.html'],
  ['embeds', 'marlowbakery.test', '/any/embeds.html'],
  ['dialogs', 'westoncourier.test', '/any/dialogs.html'],
  ['rails', 'outdoorledger.test', '/any/rails.html'],
  ['frames', 'ashbyhomes.test', '/any/frames.html'],
  ['i18n', 'technikmarkt.test', '/any/i18n.html'],
  ['video', 'streambarn.test', '/any/video.html'],
  ['forum', 'woodshed.test', '/any/forum.html'],
  ['docs', 'bannerly.test', '/any/docs.html'],
  ['hostile', 'quizzone.test', '/any/hostile.html'],
  ['variants', 'tidewater.test', '/any/variants.html'],
];

/** Runs in every frame: what is hidden, and what happened to each ground-truth element. */
export function collect() {
  const deep = (root, out = []) => {
    for (const el of root.querySelectorAll('*')) {
      out.push(el);
      if (el.shadowRoot) deep(el.shadowRoot, out);
    }
    return out;
  };
  const all = deep(document);
  const parentOf = (el) => el.parentElement ?? (el.getRootNode() instanceof ShadowRoot ? el.getRootNode().host : null);
  const state = (el) => el.getAttribute?.('data-winnow');
  const isHid = (el) => {
    const s = state(el);
    return s === 'hide' || s === 'hold';
  };
  const hiddenAnc = (el) => {
    for (let p = el; p; p = parentOf(p)) if (isHid(p)) return p;
    return null;
  };
  const gtAnc = (el) => {
    for (let p = el; p; p = parentOf(p)) if (p.dataset?.gt) return p;
    return null;
  };
  const desc = (el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`;
  const hidden = [];
  for (const el of all) {
    if (!isHid(el)) continue;
    if (hiddenAnc(parentOf(el) ?? document.createElement('i'))) continue; // nested inside another hide
    const g = gtAnc(el);
    const inside = deep(el).filter((x) => x.dataset?.gt);
    const r = el.getBoundingClientRect();
    hidden.push({
      el: desc(el),
      state: state(el),
      gtSelfOrAncestor: g ? `${g.getAttribute("gt")}:${g.getAttribute("x-name")}` : null,
      gtInside: inside.map((x) => `${x.getAttribute("gt")}:${x.getAttribute("x-name")}`),
      text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120),
      verdictAttr: el.getAttribute('data-winnow-verdict'),
      rect: [Math.round(r.x), Math.round(r.y + scrollY), Math.round(r.width), Math.round(r.height)],
    });
  }
  const gts = [];
  for (const el of all) {
    if (!el.dataset?.gt) continue;
    const whole = !!hiddenAnc(el);
    // A hidden part that is itself (inside) a nested ad unit is that ad's hide, not this unit's
    // (a keep list of classifieds that holds one sponsored item).
    const inAdBelow = (h) => { for (let x = h; x && x !== el; x = x.parentElement || x.getRootNode()?.host) if (x.dataset?.gt === 'ad') return true; return false; };
    const inner = whole ? [] : deep(el).filter(isHid).filter((h) => !inAdBelow(h));
    // "partly": something inside is hidden. How much of the unit's visible area went?
    let status = whole ? 'whole' : inner.length ? 'partly' : 'visible';
    if (status === 'partly') {
      // if every direct visible child block is hidden, call it whole
      const kids = [...(el.shadowRoot ? el.shadowRoot.children : el.children)].filter((k) => !['SCRIPT', 'STYLE'].includes(k.tagName));
      if (kids.length && kids.every((k) => isHid(k) || k.getBoundingClientRect().height < 2)) status = 'whole';
    }
    gts.push({ gt: el.getAttribute("gt"), name: el.getAttribute("x-name"), status, hiddenParts: inner.map(desc) });
  }
  const marks = all.filter((el) => state(el) && !isHid(el)).map((el) => `${desc(el)}=${state(el)}`);
  return { url: location.href, hidden, gts, otherStates: marks, overlay: !!document.querySelector('winnow-overlay') };
}

async function main() {
  const { server, port } = await startServer(0);
  const ext = await launchWithExtension({ headless: true, mapAll: true });
  if (DEBUG || MODE !== 'auto') await configure(ext.sw, { ...(DEBUG ? { debug: true } : {}), ...(MODE !== 'auto' ? { mode: MODE } : {}) });
  else await configure(ext.sw, {}); // only marks onboarding as done
  const results = {};
  for (const [name, host, p] of PAGES) {
    if (ONLY && !ONLY.includes(name)) continue;
    const url = `http://${host}:${port}${p}`;
    const page = await ext.context.newPage();
    const t0 = Date.now();
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(800);
    const tabId = await tabIdFor(ext.sw, url);
    if (MODE === 'manual') await runOnTab(ext.sw, url);
    await page.waitForTimeout(1200);
    await scrollThrough(page, 200);
    await page.waitForTimeout(3200); // late inserts on some pages (2.5–3 s)
    let st = null;
    try {
      st = await waitForQuiet(ext.sw, tabId, { quietMs: 1000, timeoutMs: 30000 });
    } catch (e) {
      st = { error: String(e) };
    }
    await scrollThrough(page, 120);
    await page.waitForTimeout(600);
    const frames = [];
    for (const f of page.frames()) {
      try {
        frames.push(await f.evaluate(collect));
      } catch (e) {
        frames.push({ url: f.url(), error: String(e).slice(0, 100) });
      }
    }
    let dump = null;
    if (DEBUG) dump = await ext.sw.evaluate((t) => chrome.tabs.sendMessage(t, { type: 'dump' }, { frameId: 0 }).catch(() => null), tabId);
    await page.screenshot({ path: path.join(SHOTS, `${name}-${MODE}${DEBUG ? '-debug' : ''}.png`), fullPage: true });
    results[name] = { url, ms: Date.now() - t0, state: st, frames, dump };
    await page.close();
  }
  await writeFile(path.join(here, OUT), JSON.stringify(results, null, 1));
  // summary
  let ads = 0, whole = 0, partly = 0, missed = 0, wrong = 0;
  for (const [name, r] of Object.entries(results)) {
    const lines = [];
    for (const f of r.frames) {
      if (f.error) continue;
      const tag = f.url === r.url ? '' : ` [frame ${new URL(f.url).host}]`;
      for (const g of f.gts) {
        if (g.gt === 'ad') {
          ads++;
          if (g.status === 'whole') whole++;
          else if (g.status === 'partly') (partly++, lines.push(`  PARTLY ad ${g.name}${tag}: ${g.hiddenParts.join(', ')}`));
          else (missed++, lines.push(`  MISSED ad ${g.name}${tag}`));
        } else if (g.status !== 'visible') {
          lines.push(`  ${g.gt === 'keep' ? 'WRONG' : 'DEBATABLE'} ${g.status} ${g.name}${tag}${g.hiddenParts.length ? ': ' + g.hiddenParts.join(', ') : ''}`);
        }
      }
      for (const h of f.hidden) {
        const ok = h.gtSelfOrAncestor?.startsWith('ad:');
        const onlyAds = !h.gtSelfOrAncestor && h.gtInside.length && h.gtInside.every((x) => x.startsWith('ad:'));
        if (!ok) {
          if (!onlyAds && !(h.gtSelfOrAncestor ?? '').startsWith('debatable')) wrong++;
          lines.push(`  HIDE-OUTSIDE-AD${tag}: ${h.el} within=${h.gtSelfOrAncestor} contains=[${h.gtInside.join(', ')}] "${h.text.slice(0, 70)}"`);
        }
      }
    }
    console.log(`${name}: popup hidden=${r.state?.hidden} empty=${r.state?.empty} phase=${r.state?.phase} cand=${r.state?.candidates}${r.state?.error ? ' ERR ' + r.state.error : ''}`);
    for (const l of lines) console.log(l);
  }
  console.log(`\nTOTAL ads=${ads} whole=${whole} partly=${partly} missed=${missed}; hides outside ad units (rough)=${wrong}`);
  await ext.close();
  server.close();
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
