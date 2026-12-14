// freeze.mjs --prep for a search results list (#b_results): tag each result with a test hook
// (data-t): adtext / adcarousel for sponsored blocks, org for organic results and answers.
const own = (it, w) => [...it.querySelectorAll('*')].some((e) => !e.closest('style, script') && e.children.length === 0 && (e.textContent || '').trim() === w);
const out = [];
let n = 0;
for (const it of [...root.children]) {
  const txt = (it.innerText || '').trim() || it.textContent || '';
  const r = it.getBoundingClientRect();
  if (!txt.trim() || r.height < 20) continue;
  const sp = own(it, 'Sponsored');
  const kind = !sp ? 'org' : /[£$€]\s?\d/.test(it.textContent || '') ? 'adcarousel' : 'adtext';
  const t = `${kind}${++n}`;
  it.setAttribute('data-t', t);
  out.push([t, Math.round(r.width), Math.round(r.height), (it.innerText || '').trim().slice(0, 60).replace(/\s+/g, ' ')]);
}
return out;
