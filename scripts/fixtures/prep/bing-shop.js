// freeze.mjs --prep for a search engine's shopping tab (#resultsContainer): tag the sponsored
// carousels (adcarousel, heading included), the unlabelled offers carousel (unl: no assertion),
// the organic product grid and its first cards (org, gridcard) and related searches (org).
const own = (it, w) => [...it.querySelectorAll('*')].some((e) => !e.closest('style, script') && e.children.length === 0 && (e.textContent || '').trim() === w);
const out = [];
let n = 0;
const tag = (el, kind) => { const t = `${kind}${++n}`; el.setAttribute('data-t', t); const r = el.getBoundingClientRect(); out.push([t, Math.round(r.width), Math.round(r.height), (el.innerText || '').trim().slice(0, 50).replace(/\s+/g, ' ')]); };
for (const c of [...root.children]) {
  if (c.getBoundingClientRect().height < 20) continue;
  if (c.matches('ol')) {
    for (const li of [...c.children]) {
      if (li.getBoundingClientRect().height < 20) continue;
      if (own(li, 'Sponsored')) tag(li, 'adcarousel');
      else if (li.querySelector('#shop_results_cont')) {
        tag(li, 'grid');
        const cards = [...li.querySelectorAll('#shop_results_cont li, #shop_results_cont [class*="card" i]')].filter((x) => { const r = x.getBoundingClientRect(); return r.height > 150 && r.width > 120 && r.width < 400; });
        const seen = new Set();
        for (const x of cards) { if ([...seen].some((s) => s.contains(x) || x.contains(s))) continue; seen.add(x); if (seen.size > 8) break; tag(x, 'gridcard'); }
      } else if ((li.innerText || '').trim()) tag(li, 'org');
    }
  } else tag(c, own(c, 'Sponsored') ? 'adcarousel' : 'unl');
}
return out;
