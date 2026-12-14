#!/usr/bin/env node
// Development aid (round 7): turn a saved real page into an offline test fixture.
//
//   node scripts/fixtures/freeze.mjs <saved.html> <original url> <root selector> <out.html>
//        [--host www.fixture-site.test] [--map brands.json] [--title "Page title"] [--lang ja]
//        [--width 1360] (the viewport width the page is laid out at before freezing)
//
// The saved page is opened headless with its scripts removed (its stylesheets load from the
// original site, at development time only). Under <root selector> every element's computed
// layout (display, box, spacing, flex/grid, fonts, colours, borders) is copied into an inline
// style, so the fixture keeps the real page's structure and geometry without the site's CSS.
// Then, in the copy:
//   - Winnow's own marks from a debug run (data-winnow*, its overlay) are removed first;
//   - scripts, styles, <link>, <noscript>, event handlers, srcset and long data-* values go;
//   - images become the fixture server's placeholders (/img/<w>x<h>/<alt>.svg);
//   - frames become /ads/creative.html on an off-site .test host (their title is kept);
//   - links to the page's own site go to --host; links elsewhere go to brand<N>.test;
//   - brand and product names are replaced from --map (JSON {"Real": "Invented"}), in text
//     and in every attribute value. Run without --map first to list the names to replace
//     (printed as NAMES).
// Nothing here runs in the extension; the output is static HTML with {{PORT}} placeholders.
import fs from 'node:fs';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const host = opt('--host', 'www.fixture-site.test');
const mapFile = opt('--map', '');
const title = opt('--title', 'Fixture');
const lang = opt('--lang', 'en');
const vw = Number(opt('--width', '1360'));
// --fragment: write only the frozen root element (to splice into another fixture page).
const fragIdx = args.indexOf('--fragment');
const fragment = fragIdx >= 0 ? (args.splice(fragIdx, 1), true) : false;
// --prep <file.js>: a function body run in the page before freezing (prune items, add data-t
// test hooks). It gets `root`; whatever it returns is printed as PREP.
const prep = opt('--prep', '');
const prepJs = prep ? fs.readFileSync(prep, 'utf8') : '';
const [file, url, rootSel, out] = args;
if (!out) { console.error('usage: freeze.mjs <saved.html> <url> <root selector> <out.html> [--host h] [--map m.json] [--title t]'); process.exit(2); }
const map = mapFile ? JSON.parse(fs.readFileSync(mapFile, 'utf8')) : {};
const body = fs.readFileSync(file, 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
const b = await chromium.launch({ headless: true });
const p = await b.newPage({ viewport: { width: vw, height: 900 } });
await p.route((u) => u.href === url, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body }));
await p.goto(url, { waitUntil: 'load', timeout: 90000 }).catch(() => {});
await p.waitForTimeout(2500);
const res = await p.evaluate(([rootSel, host, map, pageUrl, prepJs]) => {
  // A page saved from a debug run carries Winnow's own marks (data-winnow="hide", traces) and
  // overlay: remove them first, so a fixture never starts out "hidden".
  for (const e of document.querySelectorAll('*')) {
    if (e.tagName.toLowerCase().startsWith('winnow-')) { e.remove(); continue; }
    for (const a of [...e.attributes]) if (a.name.startsWith('data-winnow')) e.removeAttribute(a.name);
  }
  const root = document.querySelector(rootSel);
  if (!root) return { error: `no ${rootSel}` };
  // eslint-disable-next-line no-new-func
  const prepOut = prepJs ? new Function('root', prepJs)(root) : null;
  const PROPS = ['display', 'position', 'top', 'left', 'right', 'bottom', 'width', 'height', 'box-sizing',
    'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis', 'justify-content', 'align-items', 'row-gap', 'column-gap',
    'grid-template-columns', 'float', 'clear', 'overflow-x', 'overflow-y', 'visibility', 'opacity', 'font-size', 'font-weight',
    'font-style', 'line-height', 'color', 'background-color', 'border-top-width', 'border-top-style', 'border-top-color',
    'border-bottom-width', 'border-bottom-style', 'border-bottom-color', 'border-left-width', 'border-left-style', 'border-left-color',
    'border-right-width', 'border-right-style', 'border-right-color', 'border-radius', 'text-align', 'white-space', 'z-index',
    'vertical-align', 'list-style-type', 'text-overflow', 'clip-path'];
  const DEFAULT = { 'flex-grow': '0', 'flex-shrink': '1', 'flex-basis': 'auto', 'z-index': 'auto', 'clip-path': 'none', 'opacity': '1', 'float': 'none', 'clear': 'none', 'visibility': 'visible', 'row-gap': 'normal', 'column-gap': 'normal', 'grid-template-columns': 'none', 'text-overflow': 'clip', 'font-style': 'normal' };
  const els = [root, ...root.querySelectorAll('*')];
  const styles = els.map((el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return 'display:none';
    const parts = [];
    for (const k of PROPS) {
      const v = cs.getPropertyValue(k);
      if (!v || DEFAULT[k] === v) continue;
      if (/^border-.*-(style|color)$/.test(k) && cs.getPropertyValue(k.replace(/-(style|color)$/, '-width')) === '0px') continue;
      if (/^border-.*-width$/.test(k) && v === '0px') continue;
      if (/^(margin|padding)-/.test(k) && v === '0px') continue;
      if ((k === 'top' || k === 'left' || k === 'right' || k === 'bottom') && cs.position === 'static') continue;
      parts.push(`${k}:${v}`);
    }
    return parts.join(';');
  });
  const site = (h) => h.split('.').slice(-2).join('.');
  const own = site(new URL(pageUrl).hostname).replace(/^co\./, '');
  const ownish = (h) => h.includes(own.split('.')[0]);
  const offHosts = new Map();
  const off = (h) => { if (!offHosts.has(h)) offHosts.set(h, `brand${offHosts.size + 1}.test`); return offHosts.get(h); };
  const rename = (s) => { for (const [k, v] of Object.entries(map)) s = s.split(k).join(v); return s; };
  const names = new Map();
  els.forEach((el, i) => {
    el.setAttribute('style', styles[i]);
    for (const a of [...el.attributes]) {
      if (/^on/i.test(a.name) || a.name === 'srcset' || a.name === 'sizes' || a.name === 'nonce' || a.name === 'integrity') el.removeAttribute(a.name);
      else if (a.name.startsWith('data-') && a.value.length > 80) el.removeAttribute(a.name);
      else if (a.name !== 'style' && !(a.name === 'href' && el.tagName === 'A')) el.setAttribute(a.name, rename(a.value));
    }
    const r = el.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (el.tagName === 'IMG') {
      const alt = (el.getAttribute('alt') || 'img').slice(0, 24).replace(/[^\w ]/g, '') || 'img';
      el.setAttribute('src', `/img/${w}x${h}/${encodeURIComponent(alt)}.svg`);
      el.setAttribute('width', String(w)); el.setAttribute('height', String(h));
    }
    if (el.tagName === 'IFRAME') {
      el.removeAttribute('srcdoc');
      el.setAttribute('src', `http://ads.adnet-cdn.test:{{PORT}}/ads/creative.html?w=${w}&h=${h}&brand=Brand&host=brand-frame.test`);
    }
    if (el.tagName === 'SOURCE' || el.tagName === 'VIDEO' || el.tagName === 'TRACK') { el.removeAttribute('src'); el.removeAttribute('poster'); }
    if (el.tagName === 'A' && el.getAttribute('href') && !el.getAttribute('href').trim().startsWith('#')) {
      try {
        const u = new URL(el.getAttribute('href'), pageUrl);
        if (u.protocol === 'http:' || u.protocol === 'https:') {
          const path = (u.pathname + (u.search.length > 90 ? u.search.slice(0, 90) : u.search)).replace(/"/g, '');
          el.setAttribute('href', ownish(u.hostname) ? `http://${host}:{{PORT}}${rename(path)}` : `http://${off(u.hostname)}:{{PORT}}/landing`);
        }
      } catch { el.removeAttribute('href'); }
    }
  });
  for (const el of root.querySelectorAll('script, style, link, noscript, template, svg title')) el.remove();
  // Text: rename, and collect capitalised leading words of product titles for the map.
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const t = n.nodeValue;
    const m = /^\s*([A-Z][A-Za-z0-9&'-]{2,}(?: [A-Z][A-Za-z0-9&'-]+)?)\b/.exec(t);
    if (m && t.length > 25) names.set(m[1], (names.get(m[1]) || 0) + 1);
    n.nodeValue = rename(t);
  }
  const rb = root.getBoundingClientRect();
  return { prep: prepOut, html: root.outerHTML, left: Math.round(rb.left + scrollX), w: Math.round(rb.width), names: [...names].sort((a, b) => b[1] - a[1]).map((x) => x[0]), offHosts: [...offHosts] };
}, [rootSel, host, map, url, prepJs]);
await b.close();
if (res.error) { console.error(res.error); process.exit(1); }
const html = `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><title>${title}</title>
<!-- Rebuilt for Winnow's tests from the structure of a real page (round 7, scripts/fixtures/freeze.mjs):
     layout copied as inline styles, images and frames replaced by placeholders, brands and hosts renamed. -->
<style>body{margin:0;font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#0f1111;background:#fff}</style>
</head><body><div style="position:relative;margin-left:${res.left}px;width:${res.w}px">
${res.html}
</div></body></html>
`;
fs.writeFileSync(out, fragment ? `<!-- frozen by scripts/fixtures/freeze.mjs from a real page; brands and hosts renamed -->\n${res.html}\n` : html);
console.log(`wrote ${out} (${Math.round(html.length / 1024)} KB)`);
console.log('NAMES', JSON.stringify(res.names.slice(0, 120)));
console.log('PREP', JSON.stringify(res.prep));
console.log('OFFSITE', JSON.stringify(res.offHosts));
