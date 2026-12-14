// freeze.mjs --prep for a shop results column: keep the first 30 slots and tag each with a
// test hook (data-t): card / group / video / cfv (a "Customers frequently viewed · Sponsored"
// carousel) for sponsored units, org for organic results and widgets.
for (const it of [...root.children]) {
  const i = Number(it.getAttribute('data-index'));
  if (Number.isFinite(i) && i > 30) it.remove();
}
const own = (it, w) => [...it.querySelectorAll('*')].some((e) => !e.closest('style, script') && e.children.length === 0 && (e.textContent || '').trim() === w);
const out = [];
let n = 0;
for (const it of [...root.children]) {
  const txt = (it.innerText || '').trim() || it.textContent || '';
  const r = it.getBoundingClientRect();
  if (!txt.trim() || r.height < 20) continue;
  const sp = /(^|\n|\s)(Sponsored|スポンサー)(\s|$)/.test(txt) || !!it.querySelector('iframe[title*="Sponsored" i], iframe[title*="スポンサー"]');
  const head = (it.querySelector('h2, h3, [role=heading]')?.textContent || '').trim().slice(0, 50);
  let kind = 'org';
  if (sp) {
    if (/Customers frequently viewed|Social media picks|frequently bought|よく閲覧される商品|ソーシャルメディアのおすすめ/i.test(txt)) kind = 'cfv';
    else if (it.querySelector('video, [class*="video" i], [data-video-url]')) kind = 'video';
    else if (it.matches('[data-component-type="s-search-result"]')) kind = 'card';
    else kind = 'group';
  }
  const t = `${kind}${++n}`;
  it.setAttribute('data-t', t);
  out.push([t, Math.round(r.width), Math.round(r.height), head || txt.trim().slice(0, 50).replace(/\s+/g, ' ')]);
}
return out;
