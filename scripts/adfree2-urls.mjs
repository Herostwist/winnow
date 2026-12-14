#!/usr/bin/env node
// Builds the second ad-free list (audit/adfree2/HOW.md says how hosts were chosen and why).
//   node --experimental-strip-types scripts/adfree2-urls.mjs <file of known hosts>
// Reads audit/adfree2/hosts-candidates.txt; writes pages.txt (hard pages first), pages.jsonl
// {url, host, kind} and dropped.txt (host and reason). Plain GET requests, a generic client name.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { regDomain } from '../src/shared/features.ts';
const registrableDomain = (h) => regDomain(h.replace(/^www\./, ''));
const DIR = 'audit/adfree2/';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const lines = async (f) => (await readFile(f, 'utf8')).split('\n').map((l) => l.trim()).filter(Boolean);
const known = new Set((await lines(process.argv[2])).map((h) => registrableDomain(h)));
const hosts = await lines(DIR + 'hosts-candidates.txt');
const hash = (s) => createHash('sha256').update(s).digest('hex');
const ADS = /adsbygoogle|googletag\.|\/gpt\.js|amazon-adsystem|carbonads|ethicalads|taboola|outbrain/i;
const EN = ['sponsored', 'advertisement', 'ad', 'promoted', 'partner'];
const W = { de: ['Anzeige', 'Werbung', 'gesponsert', 'Partner'], fr: ['publicité', 'annonce', 'sponsorisé', 'partenaire'], es: ['publicidad', 'anuncio', 'patrocinado'], it: ['pubblicità', 'annuncio', 'sponsorizzato'], nl: ['advertentie', 'reclame', 'gesponsord'], sv: ['annons', 'reklam', 'sponsrad'], da: ['annonce', 'reklame', 'sponsoreret'], no: ['annonse', 'reklame', 'sponset'], nb: ['annonse', 'reklame', 'sponset'], fi: ['mainos', 'mainonta', 'sponsoroitu'], pt: ['publicidade', 'anúncio', 'patrocinado'], pl: ['reklama', 'ogłoszenie', 'sponsorowany'], cs: ['reklama', 'inzerát', 'sponzor'], hu: ['hirdetés', 'reklám', 'szponzorált'], ca: ['publicitat', 'anunci', 'patrocinat'] };
const HARD = /\b(advert\w*|sponsor\w*|promoted|marketing|ads?|Anzeigen?|Werbung\w*|publicité|publicidad|pubblicità|annonces?|annonser?|reklam\w*|reclame|advertentie\w*|mecenat\w*|patrocin\w*)\b/i;
const SKIP = /\.(pdf|jpe?g|png|gif|svg|zip|docx?|xlsx?|pptx?|mp[34]|ics|xml|rss|json)(\?|$)|\/(login|signin|logout|cart|basket|rss|feed|wp-json)\b|^mailto|^tel/i;
async function get(url) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'en;q=0.9,*;q=0.5' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok || !/html/.test(r.headers.get('content-type') ?? '')) return null;
    return { url: r.url, html: (await r.text()).slice(0, 3_000_000) };
  } catch { return null; }
}
const dec = (s) => s.replace(/&amp;/g, '&').replace(/&#x?[0-9a-f]+;|&\w+;/gi, ' ');
const attr = (tag, n) => dec(tag.match(new RegExp(`\\s${n}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(2).find((x) => x !== undefined) ?? '');
function links(p) {
  const out = new Map();
  for (const m of p.html.matchAll(/<a\b([^>]*)>([\s\S]{0,600}?)<\/a>/gi)) {
    const h = attr(' ' + m[1], 'href');
    if (!h || h.startsWith('#') || SKIP.test(h)) continue;
    let u; try { u = new URL(h, p.url); } catch { continue; }
    if (!/^https?:/.test(u.protocol) || registrableDomain(u.hostname) !== registrableDomain(new URL(p.url).hostname)) continue;
    u.hash = '';
    if (!out.has(u.href)) out.set(u.href, dec(m[2].replace(/<[^>]+>/g, ' ')).trim());
  }
  return out;
}
function searchForm(p) {
  for (const m of p.html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    if (/post/i.test(attr(' ' + m[1], 'method'))) continue;
    const ins = [...m[2].matchAll(/<input\b([^>]*)>/gi)].map((x) => ' ' + x[1]);
    const q = ins.find((i) => attr(i, 'name') && /^(search|text|)$/i.test(attr(i, 'type')) && /search|such|recherch|busc|cerc|zoek|s[øöo]k|haku|szuk|hled|keres|query|^q$|^s$|term|keyword/i.test(attr(i, 'name') + ' ' + attr(i, 'placeholder') + ' ' + attr(i, 'type') + ' ' + attr(i, 'aria-label')));
    if (!q) continue;
    const hidden = ins.filter((i) => /hidden/i.test(attr(i, 'type')) && attr(i, 'name') && attr(i, 'value').length < 60);
    return (w) => { const u = new URL(attr(' ' + m[1], 'action') || p.url, p.url); for (const h of hidden) u.searchParams.set(attr(h, 'name'), attr(h, 'value')); u.searchParams.set(attr(q, 'name'), w); return u.href; };
  }
  return null;
}
const rows = []; const dropped = []; const seen = new Set();
async function one(host) {
  if (known.has(registrableDomain(host))) return dropped.push(`${host}\tknown`);
  const home = (await get(`https://www.${host}/`)) ?? (await get(`https://${host}/`));
  if (!home) return dropped.push(`${host}\tno home page`);
  const dom = registrableDomain(new URL(home.url).hostname);
  if (known.has(dom)) return dropped.push(`${host}\tknown as ${dom}`);
  if (seen.has(dom)) return dropped.push(`${host}\tsame site as another`);
  seen.add(dom);
  if (ADS.test(home.html)) return dropped.push(`${host}\tloads an advert script`);
  const lang = (attr(' ' + (home.html.match(/<html\b([^>]*)>/i)?.[1] ?? ''), 'lang') || 'en').slice(0, 2).toLowerCase();
  const form = searchForm(home); const used = new Set(); let nS = 0; let nP = 0;
  const add = (url, kind) => { if (used.has(url)) return false; used.add(url); rows.push({ url, host: dom, kind }); return true; };
  const pool = new Map(links(home));
  if (form) {
    const words = [...(W[lang] ?? EN)].sort((a, b) => (hash(dom + a) < hash(dom + b) ? -1 : 1));
    for (const w of words) {
      if (nS >= 3) break;
      const r = await get(form(w));
      if (!r || ADS.test(r.html) || registrableDomain(new URL(r.url).hostname) !== dom) continue;
      const body = r.html.replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
      if ((body.toLowerCase().split(w.toLowerCase()).length - 1) < 3) continue; // the box alone repeats it once or twice
      if (add(form(w), 'hard-search')) nS++;
      for (const [u, t] of links(r)) if (!pool.has(u)) pool.set(u, t);
    }
  }
  for (const [u, t] of pool) { if (nP >= 4) break; let path; try { path = decodeURIComponent(new URL(u).pathname); } catch { continue; } if (new URL(u).search.length < 60 && HARD.test(t + ' ' + path.replace(/[-_/]/g, ' ')) && add(u, 'hard-page')) nP++; }
  add(home.url, 'plain');
  [...links(home).keys()].filter((u) => !used.has(u) && !new URL(u).search).sort((a, b) => (hash(a) < hash(b) ? -1 : 1)).slice(0, 4).forEach((u) => add(u, 'plain'));
}
const todo = [...hosts];
await Promise.all(Array.from({ length: 16 }, async () => { while (todo.length) { const h = todo.shift(); try { await one(h); } catch (e) { dropped.push(`${h}\t${e.message}`); } } }));
// Hard pages first; inside each kind a hashed order, so that a partial run is a fair sample.
const rank = { 'hard-search': 0, 'hard-page': 1, plain: 2 };
rows.sort((a, b) => rank[a.kind] - rank[b.kind] || (hash(a.url) < hash(b.url) ? -1 : 1));
await writeFile(DIR + 'pages.txt', rows.map((r) => r.url).join('\n') + '\n');
await writeFile(DIR + 'pages.jsonl', rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
await writeFile(DIR + 'dropped.txt', dropped.sort().join('\n') + '\n');
const n = (k) => rows.filter((r) => r.kind === k).length;
console.log(`${new Set(rows.map((r) => r.host)).size} hosts, ${rows.length} pages: ${n('hard-search')} search, ${n('hard-page')} hard, ${n('plain')} plain; ${dropped.length} hosts dropped`);
