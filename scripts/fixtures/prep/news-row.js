// freeze.mjs --prep for a news section: tag each article with a test hook (data-t): spon<N> when
// it carries its own "Sponsored" label (any case), story<N> otherwise.
const own = (it) => [...it.querySelectorAll('*')].some((e) => e.children.length === 0 && /^sponsored$/i.test((e.textContent || '').trim()));
const out = [];
let n = 0;
for (const it of root.querySelectorAll('article')) {
  const r = it.getBoundingClientRect();
  if (r.height < 20) continue;
  const t = `${own(it) ? 'spon' : 'story'}${++n}`;
  it.setAttribute('data-t', t);
  out.push([t, Math.round(r.width), Math.round(r.height), (it.innerText || it.textContent || '').trim().slice(0, 70).replace(/\s+/g, ' ')]);
}
return out;
