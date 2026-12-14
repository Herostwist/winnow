#!/usr/bin/env node
// Ad-carrying page lists (round 6), from audit/adsites/sites.txt:
//
//   node scripts/adsite-urls.mjs
//
// For each site: its home page, up to four article or section pages linked from it, and one
// search page when the home page has a search form (a product word as the query). Sites are
// then split by registrable domain:
//   seen       the site is in any earlier list (audit/*.txt, the checker's lists, the training
//              crawl): usable for training and tuning only
//   tune       40% of the rest: the gate's training and threshold choice
//   val        15%: validation of labelled-unit recall (never tuned on)
//   untouched  45%: wrong hides judged by the teacher; never used for any decision
// Output: audit/adsites/{tune,val,untouched,seen}.txt and sites-split.json.
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const domainOf = (h) => {
  h = h.replace(/^www\./, '').toLowerCase();
  const p = h.split('.');
  return p.slice(/^(co|com|org|gov|ac|net|go|or|ne)$/.test(p[p.length - 2] ?? '') && p.length > 2 ? -3 : -2).join('.');
};
const sites = (await readFile('audit/adsites/sites.txt', 'utf8')).split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);

// Everything any earlier list or the training crawl touched.
const seenDomains = new Set();
const lists = (await readdir('audit')).filter((f) => f.endsWith('.txt')).map((f) => `audit/${f}`);
lists.push('audit/pool/candidates.txt', 'training/collect/sites.tsv');
for (const f of lists) {
  for (const l of (await readFile(f, 'utf8').catch(() => '')).split('\n')) {
    const m = /https?:\/\/[^\s/]+/.exec(l);
    if (m) seenDomains.add(domainOf(new URL(m[0]).hostname));
  }
}

const QUERY = { de: 'laptop', fr: 'ordinateur portable', es: 'portátil', it: 'portatile', nl: 'laptop', pl: 'laptop', pt: 'notebook', ja: 'ノートパソコン', ko: '노트북', default: 'laptop' };
const langOfDomain = (d) => (/\.(de|at|ch)$/.test(d) ? 'de' : /\.(fr|be)$/.test(d) ? 'fr' : /\.es$/.test(d) ? 'es' : /\.it$/.test(d) ? 'it' : /\.nl$/.test(d) ? 'nl' : /\.pl$/.test(d) ? 'pl' : /\.(pt|br)$/.test(d) ? 'pt' : /\.jp$/.test(d) ? 'ja' : /\.kr$/.test(d) ? 'ko' : 'default');

async function expand(domain) {
  const home = `https://www.${domain}/`.replace('www.www.', 'www.');
  const urls = [domain.split('.').length > 2 && !/^(co|com)\./.test(domain.split('.').slice(-2).join('.')) ? `https://${domain}/` : home];
  let html = '';
  let base = urls[0];
  try {
    const r = await fetch(urls[0], { headers: { 'User-Agent': UA, 'Accept-Language': 'en-GB,en;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    base = r.url || base;
    urls[0] = base;
    if (r.ok) html = (await r.text()).slice(0, 2_000_000);
  } catch {
    /* home page only */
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
    // Article-like: a long slug or a dated path; section-like: one short segment.
    const segs = p.split('/').filter(Boolean);
    const slug = segs[segs.length - 1] ?? '';
    const article = segs.length >= 2 && (slug.length >= 25 || /\d{4,}/.test(p));
    if (!article) continue;
    const key = u.origin + u.pathname;
    if (!arts.includes(key)) arts.push(key);
    if (arts.length >= 30) break;
  }
  // Spread the picks over the page (top stories, middle, bottom).
  for (const i of [0, 1, Math.floor(arts.length / 4), Math.floor(arts.length / 2), Math.floor((3 * arts.length) / 4), arts.length - 2, arts.length - 1]) if (arts[i] && !urls.includes(arts[i])) urls.push(arts[i]);
  // A search page, when the home page has a GET search form.
  const form = /<form\b[^>]*action="([^"]*)"[^>]*>([\s\S]{0,3000}?)<\/form>/gi;
  for (const m of html.matchAll(form)) {
    if (/method="post"/i.test(m[0])) continue;
    const input = /<input\b[^>]*\bname="([^"]+)"[^>]*>/gi;
    let name = null;
    for (const im of m[2].matchAll(input)) {
      if (/type="(search|text)"|placeholder="[^"]*(search|such|cherch|busc|cerca|zoek|szukaj|検索|검색)/i.test(im[0]) || /^(q|query|search|s|k|keyword|keywords|text|term|searchTerm|search_query)$/i.test(im[1])) {
        name = im[1];
        break;
      }
    }
    if (!name) continue;
    try {
      const a = new URL(m[1].replace(/&amp;/g, '&') || '/search', base);
      if (a.hostname !== host) continue;
      a.searchParams.set(name, QUERY[langOfDomain(domain)] ?? QUERY.default);
      urls.push(a.toString());
    } catch {
      /* skip */
    }
    break;
  }
  return urls;
}

const out = { tune: [], val: [], untouched: [], seen: [] };
const split = {};
let k = 0;
const queue = sites.map((s) => s.replace(/^www\./, ''));
async function worker() {
  while (queue.length) {
    const d = queue.shift();
    const dom = domainOf(d);
    const urls = await expand(d);
    const h = createHash('sha1').update(dom).digest()[0] / 256;
    const side = seenDomains.has(dom) ? 'seen' : h < 0.4 ? 'tune' : h < 0.55 ? 'val' : 'untouched';
    split[dom] = side;
    out[side].push(`# ${dom}`, ...urls);
    console.log(`[${++k}/${sites.length}] ${dom} → ${side}, ${urls.length} page(s)`);
  }
}
await Promise.all(Array.from({ length: 8 }, worker));
for (const [side, rows] of Object.entries(out)) await writeFile(`audit/adsites/${side}.txt`, rows.join('\n') + '\n');
await writeFile('audit/adsites/sites-split.json', JSON.stringify(split, null, 1));
for (const [side, rows] of Object.entries(out)) console.log(side, rows.filter((r) => !r.startsWith('#')).length, 'pages,', rows.filter((r) => r.startsWith('#')).length, 'sites');
