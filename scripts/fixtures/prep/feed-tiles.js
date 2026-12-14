// freeze.mjs --prep for a recommendation feed that mixes the site's own stories with sponsored
// tiles: tag each tile (a repeated item holding a link) with data-t: spon<N> when it carries its
// own "Sponsored" label, org<N> otherwise.
const own = (it) => [...it.querySelectorAll('*')].some((e) => e.children.length === 0 && /^sponsored$/i.test((e.textContent || '').trim()));
const kids = (el) => [...el.children].filter((c) => c.querySelector('a[href]'));
// The tile list: the element with the most link-holding children of one tag.
let list = root, best = 0;
for (const el of [root, ...root.querySelectorAll('*')]) { const k = kids(el); if (k.length > best) { best = k.length; list = el; } }
const out = [];
let n = 0;
for (const it of kids(list)) {
  const r = it.getBoundingClientRect();
  const t = `${own(it) ? 'spon' : 'org'}${++n}`;
  it.setAttribute('data-t', t);
  out.push([t, Math.round(r.width), Math.round(r.height), (it.innerText || it.textContent || '').trim().slice(0, 60).replace(/\s+/g, ' ')]);
}
return out;
