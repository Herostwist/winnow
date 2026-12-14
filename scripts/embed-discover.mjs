// Round 7: find ad-free pages that hold embedded frames (video, maps, charts, social posts, code
// sandboxes, comments, payment and captcha demos), as negatives for the frame model.
//   node scripts/embed-discover.mjs [--conc 8] [--hosts 700] [--per-host 10]
// Starts from non-commercial seed sites (government, universities, museums and libraries, open-
// source projects, developer documentation, embed providers' own documentation, non-profits),
// follows same-site links (preferring pages that look like video, map, event or blog pages) and
// links to other government, university and international-organisation hosts. A page is kept
// when it holds at least one visible frame of 40×30 px or more. Plain headless Chromium, no
// extension, throwaway profile, public pages only: never signs in, never submits a form.
// Output: audit/adfree/embeds-pages.jsonl {url, site, frames:[{host, w, h, offsite}]}, then
// audit/adfree/embeds-train.txt and embeds-test.txt split by site (ad-free test sites, and one
// site in four by a hash of its name, are test). Nothing here is a filter list: frames are found
// by being frames; whether a frame is an advert is decided later by the judges.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { chromium } from 'playwright';
import { regDomain } from '../training/label/sites.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(`--${k}`) ? Number(argv[argv.indexOf(`--${k}`) + 1]) : d);
const CONC = opt('conc', 8), MAX_HOSTS = opt('hosts', 700), PER_HOST = opt('per-host', 10), MAX_DEPTH = opt('depth', 3);
const OUT = 'audit/adfree/embeds-pages.jsonl';

const SEEDS = `gov.uk nhs.uk ons.gov.uk metoffice.gov.uk parliament.uk nationalarchives.gov.uk nasa.gov noaa.gov usgs.gov nps.gov nih.gov cdc.gov epa.gov energy.gov loc.gov archives.gov census.gov
canada.ca australia.gov.au abs.gov.au bom.gov.au govt.nz stats.govt.nz bundesregierung.de destatis.de dwd.de bund.de insee.fr service-public.fr ine.es istat.it rijksoverheid.nl cbs.nl
government.se scb.se regjeringen.no ssb.no stat.fi dst.dk admin.ch gov.ie cso.ie europa.eu europarl.europa.eu ecb.europa.eu un.org who.int unesco.org unicef.org worldbank.org imf.org oecd.org
wto.org ilo.org unhcr.org wfp.org iaea.org esa.int eso.org home.cern jma.go.jp ibge.gov.br gov.sg data.gov.sg
mit.edu stanford.edu harvard.edu berkeley.edu ox.ac.uk cam.ac.uk ucl.ac.uk imperial.ac.uk ed.ac.uk manchester.ac.uk ethz.ch epfl.ch tum.de uni-heidelberg.de uva.nl tudelft.nl ku.dk uio.no helsinki.fi kth.se
utoronto.ca mcgill.ca ubc.ca unimelb.edu.au sydney.edu.au anu.edu.au auckland.ac.nz u-tokyo.ac.jp kyoto-u.ac.jp nus.edu.sg princeton.edu yale.edu columbia.edu cornell.edu caltech.edu cmu.edu umich.edu
washington.edu utexas.edu ucla.edu uchicago.edu upenn.edu duke.edu jhu.edu nyu.edu gatech.edu illinois.edu wisc.edu ocw.mit.edu edx.org khanacademy.org
metmuseum.org moma.org si.edu amnh.org britishmuseum.org nhm.ac.uk vam.ac.uk tate.org.uk nationalgallery.org.uk sciencemuseum.org.uk louvre.fr centrepompidou.fr rijksmuseum.nl vangoghmuseum.nl
museodelprado.es uffizi.it smb.museum deutsches-museum.de artic.edu getty.edu guggenheim.org whitney.org lacma.org sfmoma.org bl.uk europeana.eu bnf.fr dnb.de kb.nl
mozilla.org apache.org python.org rust-lang.org go.dev nodejs.org kubernetes.io cncf.io linuxfoundation.org debian.org fedoraproject.org archlinux.org gnome.org kde.org blender.org godotengine.org inkscape.org
gimp.org libreoffice.org wordpress.org drupal.org eff.org creativecommons.org wikimediafoundation.org openstreetmap.org osmfoundation.org qgis.org r-project.org julialang.org numpy.org jupyter.org pytorch.org
svelte.dev react.dev vuejs.org angular.dev astro.build nextjs.org deno.com bun.sh typescriptlang.org web.dev developer.chrome.com developer.mozilla.org w3.org letsencrypt.org signal.org torproject.org
matrix.org joinmastodon.org gnu.org fsf.org opensource.org sqlite.org postgresql.org prometheus.io grafana.com github.blog d3js.org observablehq.com leafletjs.com openlayers.org plotly.com
datawrapper.de flourish.studio public.tableau.com figma.com loom.com typeform.com calendly.com docs.stripe.com developer.paypal.com codesandbox.io stackblitz.com hcaptcha.com giscus.app disqus.com
amnesty.org icrc.org msf.org oxfam.org wwf.org greenpeace.org nature.org audubon.org rspb.org.uk nationaltrust.org.uk english-heritage.org.uk ted.com gatesfoundation.org wellcome.org mozillafoundation.org
vimeo.com/blog soundcloud.com/pages spotify.design developers.google.com/youtube developers.google.com/maps docs.mapbox.com docs.observablehq.com academy.datawrapper.de help.flourish.studio`
  .split(/\s+/).filter(Boolean).map((s) => (s.includes('/') ? `https://${s}` : `https://www.${s.replace(/^www\./, '')}`));
// A bare "www." guess is retried without it below when it fails.
const OUTWARD = /\.(gov|edu|int|mil)$|\.(gov|ac|edu|govt|gob|gouv|gv|go)\.[a-z]{2}$|\.gouv\.fr$|\.europa\.eu$|\.admin\.ch$|\.museum$|\.bund\.de$/;
const PREFER = /video|watch|media|map|karte|carte|mapa|event|visit|tour|tutorial|demo|example|example|gallery|showcase|embed|podcast|lecture|talk|news|blog|story|stories|data|chart|explore/i;

const seenUrl = new Set(), hostCount = new Map(), queue = [];
// Pages kept by an earlier run are not written twice (they are visited again, so that their links are followed).
const prevKept = new Set();
if (fs.existsSync(OUT)) for (const l of fs.readFileSync(OUT, 'utf8').split('\n').filter(Boolean)) prevKept.add(JSON.parse(l).url);
// Round 7 (second pass): the ad-free list's sites are seeds too (their test sites land in the test split below).
for (const l of fs.readFileSync('audit/adfree/all.txt', 'utf8').split('\n')) {
  if (!/^https?:/.test(l)) continue;
  const u = new URL(l.trim());
  SEEDS.push(`${u.protocol}//${u.hostname}/`);
}
for (const u of [...new Set(SEEDS)]) queue.push({ url: u, depth: 0, seed: true });
// Links to other government, university and international-organisation sites start a new site at
// depth 0; they wait in their own queue, taken in turn with same-site pages, so the crawl spreads
// over many sites instead of exhausting a few.
const outQueue = [];
const out = fs.createWriteStream(OUT, { flags: 'a' });
// Every visit is logged with the links it queued, so a restart (for example at a lower
// concurrency) carries on from the same frontier instead of visiting the same pages again.
const STATE = 'audit/adfree/embeds-visited.jsonl';
const restored = [];
if (fs.existsSync(STATE)) for (const l of fs.readFileSync(STATE, 'utf8').split('\n').filter(Boolean)) { try { restored.push(JSON.parse(l)); } catch {} }
const state = fs.createWriteStream(STATE, { flags: 'a' });
const browser = await chromium.launch({ headless: true });
let visited = 0, kept = 0, frames = 0;
const keptSites = new Set();

async function visit(job) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, locale: 'en-GB' });
  const page = await ctx.newPage();
  try {
    let res = await page.goto(job.url, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => null);
    if ((!res || res.status() >= 400) && job.seed && job.url.includes('://www.')) res = await page.goto(job.url.replace('://www.', '://'), { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => null);
    if (!res || res.status() >= 400) return;
    const finalUrl = page.url();
    const site = regDomain(new URL(finalUrl).hostname);
    await page.waitForTimeout(2000);
    await page.evaluate(async () => {
      for (let y = 0; y < Math.min(document.body?.scrollHeight ?? 0, 12000); y += 900) {
        scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 150));
      }
      scrollTo(0, 0);
    }).catch(() => {});
    await page.waitForTimeout(1200);
    const info = await page.evaluate(() => {
      const fr = [...document.querySelectorAll('iframe')].map((f) => {
        const b = f.getBoundingClientRect();
        let host = '';
        try { host = new URL(f.src, location.href).hostname; } catch {}
        return { host, w: Math.round(b.width), h: Math.round(b.height) };
      }).filter((f) => f.w >= 40 && f.h >= 30 && f.host);
      const links = [...document.querySelectorAll('a[href]')].map((a) => a.href).filter((h) => /^https?:/.test(h));
      return { fr, links };
    }).catch(() => ({ fr: [], links: [] }));
    visited++;
    const fr = info.fr.map((f) => ({ ...f, offsite: regDomain(f.host) !== site }));
    if (fr.length && !prevKept.has(finalUrl)) {
      out.write(JSON.stringify({ url: finalUrl, site, frames: fr }) + '\n');
      kept++; frames += fr.length; keptSites.add(site);
    }
    const cand = [], outward = [];
    for (const h of info.links) {
      let u;
      try { u = new URL(h); } catch { continue; }
      u.hash = '';
      if (/\.(pdf|zip|jpg|png|mp4|docx?|xlsx?)$/i.test(u.pathname) || /login|signin|sign-in|account|cart|checkout\/?$/i.test(u.pathname)) continue;
      const s2 = regDomain(u.hostname);
      if (s2 !== site) {
        if (OUTWARD.test(u.hostname) && !hostCount.has(s2)) outward.push(`${u.protocol}//${u.hostname}/`);
        continue;
      }
      cand.push(u.href);
    }
    cand.sort((a, b) => PREFER.test(b) - PREFER.test(a));
    const outs = [...new Set(outward)].slice(0, 15), ins = job.depth >= MAX_DEPTH ? [] : cand.slice(0, 25);
    state.write(JSON.stringify({ url: job.url, site, depth: job.depth, kept: fr.length > 0, outs, ins }) + '\n');
    for (const u of outs) outQueue.push({ url: u, depth: 0 });
    for (const u of ins) queue.push({ url: u, depth: job.depth + 1 });
  } finally {
    await ctx.close().catch(() => {});
  }
}

let turn = 0;
function next() {
  // Seeds first, then the rest; at most PER_HOST pages and MAX_HOSTS sites.
  while (queue.length || outQueue.length) {
    const i = queue.findIndex((j) => j.seed);
    const job = i >= 0 ? queue.splice(i, 1)[0] : (++turn % 2 && outQueue.length) || !queue.length ? outQueue.shift() : queue.shift();
    if (seenUrl.has(job.url)) continue;
    let site;
    try { site = regDomain(new URL(job.url).hostname); } catch { continue; }
    const c = hostCount.get(site) ?? 0;
    // A site that has already shown a frame may give up to three times as many pages.
    if (c >= (keptSites.has(site) ? 3 * PER_HOST : PER_HOST) || (!hostCount.has(site) && hostCount.size >= MAX_HOSTS)) continue;
    hostCount.set(site, c + 1);
    seenUrl.add(job.url);
    return job;
  }
  return null;
}

for (const r of restored) {
  seenUrl.add(r.url);
  hostCount.set(r.site, (hostCount.get(r.site) ?? 0) + 1);
  if (r.kept) keptSites.add(r.site);
}
for (const r of restored) {
  for (const u of r.outs) outQueue.push({ url: u, depth: 0 });
  for (const u of r.ins) queue.push({ url: u, depth: r.depth + 1 });
}
if (restored.length) console.log(`restored ${restored.length} visits, ${queue.length + outQueue.length} queued`);
const t0 = Date.now();
await Promise.all(Array.from({ length: CONC }, async () => {
  for (let job; (job = next()); ) {
    await Promise.race([visit(job), new Promise((r) => setTimeout(r, 45000))]).catch(() => {});
    if (visited % 50 === 0) console.log(`${visited} pages, ${kept} kept, ${frames} frames on ${keptSites.size} sites (${Math.round((Date.now() - t0) / 1000)} s)`);
  }
}));
out.end();
await browser.close();

// Split by site.
const test = new Set(fs.readFileSync('audit/adfree/test.txt', 'utf8').split(/\s+/).filter(Boolean).map((u) => regDomain(new URL(u).hostname)));
const rows = fs.readFileSync(OUT, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const isTest = (s) => test.has(s) || crypto.createHash('sha1').update(s).digest()[0] % 4 === 0;
const tr = rows.filter((r) => !isTest(r.site)), te = rows.filter((r) => isTest(r.site));
fs.writeFileSync('audit/adfree/embeds-train.txt', tr.map((r) => r.url).join('\n') + '\n');
fs.writeFileSync('audit/adfree/embeds-test.txt', te.map((r) => r.url).join('\n') + '\n');
const sum = (a) => a.reduce((s, r) => s + r.frames.length, 0);
console.log(JSON.stringify({ pages: rows.length, train: { pages: tr.length, sites: new Set(tr.map((r) => r.site)).size, frames: sum(tr) }, test: { pages: te.length, sites: new Set(te.map((r) => r.site)).size, frames: sum(te) } }));
