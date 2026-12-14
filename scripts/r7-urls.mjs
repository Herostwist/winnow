#!/usr/bin/env node
// Round 7 unseen-data lists, from audit/r7/candidates.txt:
//
//   node scripts/r7-urls.mjs
//
// Only sites no earlier list, split or crawl touched (every audit/**/*.txt, sites-split.json,
// training/collect/sites.tsv, the ad-free lists) are used. For each: the home page, up to six
// article or section pages linked from it, and one search page (adsite-urls.mjs's expand()).
// Sites are split by a hash of the registrable domain:
//   untouched  85%: the round-7 untouched set, run once at the end, wrong hides judged
//   fresh      15%: the pool the fresh labelled list (40+ pages) is drawn from
// Output: audit/r7/{untouched,fresh-pool}.txt and audit/r7/split.json.
import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const domainOf = (h) => {
  h = h.replace(/^www\./, '').toLowerCase();
  const p = h.split('.');
  return p.slice(/^(co|com|org|gov|ac|net|go|or|ne)$/.test(p[p.length - 2] ?? '') && p.length > 2 ? -3 : -2).join('.');
};
async function walk(dir) {
  const out = [];
  for (const f of await readdir(dir).catch(() => [])) {
    const p = path.join(dir, f);
    const s = await stat(p);
    if (s.isDirectory()) out.push(...(await walk(p)));
    else if (/\.(txt|tsv)$/.test(f) && !p.startsWith('audit/r7/')) out.push(p);
  }
  return out;
}
const seen = new Set(Object.keys(JSON.parse(await readFile('audit/adsites/sites-split.json', 'utf8'))).map(domainOf));
for (const f of [...(await walk('audit')), 'training/collect/sites.tsv']) {
  for (const l of (await readFile(f, 'utf8').catch(() => '')).split('\n')) {
    for (const m of l.matchAll(/https?:\/\/([^\s/"']+)/g)) seen.add(domainOf(m[1]));
    const bare = l.replace(/#.*/, '').trim();
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(bare)) seen.add(domainOf(bare));
  }
}
const cands = (await readFile('audit/r7/candidates.txt', 'utf8')).split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
const fresh = [...new Set(cands.map(domainOf))].filter((d) => !seen.has(d));
console.log(`${cands.length} candidates, ${fresh.length} never seen`);

const QUERY = { de: 'laptop', fr: 'ordinateur portable', es: 'portátil', it: 'portatile', nl: 'laptop', pl: 'laptop', pt: 'notebook', default: 'laptop' };
const langOf = (d) => (/\.(de|at|ch)$/.test(d) ? 'de' : /\.(fr|be)$/.test(d) ? 'fr' : /\.es$/.test(d) ? 'es' : /\.it$/.test(d) ? 'it' : /\.nl$/.test(d) ? 'nl' : /\.pl$/.test(d) ? 'pl' : /\.(pt|br)$/.test(d) ? 'pt' : 'default');

async function expand(domain) {
  const first = domain.split('.').length > 2 && !/\.(co|com)\.[a-z]{2}$/.test(domain) ? `https://${domain}/` : `https://www.${domain}/`;
  const urls = [first];
  let html = '';
  let base = first;
  try {
    const r = await fetch(first, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-GB,en;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    base = r.url || base;
    urls[0] = base;
    if (r.ok) html = (await r.text()).slice(0, 2_000_000);
    else return [];
  } catch {
    return [];
  }
  const host = new URL(base).hostname;
  const arts = [];
  for (const m of html.matchAll(/<a\b[^>]*\bhref="([^"#]+)"/gi)) {
    let u;
    try {
      u = new URL(m[1].replace(/&amp;/g, '&'), base);
    } catch {
      continue;
    }
    if (u.hostname !== host || !/^https?:$/.test(u.protocol)) continue;
    const p = u.pathname;
    if (/login|signin|sign-in|account|register|subscribe|abo|cart|basket|checkout|privacy|cookie|terms|impressum|contact|about|help|faq|newsletter|\.(jpg|png|pdf|xml|rss)$/i.test(p + u.search)) continue;
    const segs = p.split('/').filter(Boolean);
    const slug = segs[segs.length - 1] ?? '';
    if (!(segs.length >= 2 && (slug.length >= 25 || /\d{4,}/.test(p)))) continue;
    const key = u.origin + u.pathname;
    if (!arts.includes(key)) arts.push(key);
    if (arts.length >= 30) break;
  }
  for (const i of [0, 1, Math.floor(arts.length / 3), Math.floor(arts.length / 2), Math.floor((2 * arts.length) / 3), arts.length - 1]) if (arts[i] && !urls.includes(arts[i])) urls.push(arts[i]);
  for (const m of html.matchAll(/<form\b[^>]*action="([^"]*)"[^>]*>([\s\S]{0,3000}?)<\/form>/gi)) {
    if (/method="post"/i.test(m[0])) continue;
    let name = null;
    for (const im of m[2].matchAll(/<input\b[^>]*\bname="([^"]+)"[^>]*>/gi)) {
      if (/type="(search|text)"/i.test(im[0]) || /^(q|query|search|s|k|keyword|keywords|text|term)$/i.test(im[1])) {
        name = im[1];
        break;
      }
    }
    if (!name) continue;
    try {
      const a = new URL(m[1].replace(/&amp;/g, '&') || '/search', base);
      if (a.hostname !== host) continue;
      a.searchParams.set(name, QUERY[langOf(domain)] ?? QUERY.default);
      urls.push(a.toString());
    } catch {}
    break;
  }
  return urls;
}

const out = { untouched: [], 'fresh-pool': [] };
const split = {};
let k = 0;
const queue = [...fresh];
async function worker() {
  while (queue.length) {
    const d = queue.shift();
    const urls = await expand(d);
    const side = createHash('sha1').update(`r7:${d}`).digest()[0] / 256 < 0.15 ? 'fresh-pool' : 'untouched';
    if (urls.length < 2) {
      console.log(`[${++k}/${fresh.length}] ${d}: unreachable or no links, skipped`);
      continue;
    }
    split[d] = side;
    out[side].push(`# ${d}`, ...urls);
    console.log(`[${++k}/${fresh.length}] ${d} → ${side}, ${urls.length} page(s)`);
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
for (const [side, rows] of Object.entries(out)) await writeFile(`audit/r7/${side}.txt`, rows.join('\n') + '\n');
await writeFile('audit/r7/split.json', JSON.stringify(split, null, 1));
for (const [side, rows] of Object.entries(out)) console.log(side, rows.filter((r) => !r.startsWith('#')).length, 'pages,', rows.filter((r) => r.startsWith('#')).length, 'sites');
