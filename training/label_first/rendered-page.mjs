import { scan } from './extract.mjs';

// In the isolated browser world. Inspection runs *after* the predictions.
// Retain references only until the last screenshot's geometry check.
let stable;
export const verify = ids => stable(ids);

export async function snapshot(shop) {
  return scan([], ({ ids, boxes, seeds, describe, visible, rect }) => {
    // Separate unlabelled image controls for retail pages without badge text.
    // Never add these nodes to the disclosure seeds.
    const probes = [];
    if (shop) {
      for (const img of document.querySelectorAll('a[href] img')) {
        if (!visible(img) || img.naturalWidth < 80 || img.closest('nav,header,footer')) continue;
        const r = rect(img);
        if (r.w < 95 || r.h < 90 || r.y > innerHeight || r.x < 0 || r.x + r.w > innerWidth) continue;
        const chain = [];
        for (let e = img; e && e !== document.body && chain.length < 9; e = e.parentElement) {
          const p = rect(e);
          if (p.w > 850 || p.h > 950 || seeds.some(s => e.contains(s.el))) break;
          chain.push({ id: describe(e), depth: chain.length, siblings: [] });
        }
        if (!chain.some(c => boxes[c.id].price && boxes[c.id].pictures === 1 && boxes[c.id].chars > 6)) continue;
        probes.push({ id: chain[0].id, chain, raw: '(unlabelled image)', source: 'control' });
        break;
      }
    }
    const elements = new Map();
    for (const [el, id] of ids) {
      if (!boxes[id]) continue;
      elements.set(id, el);
      const imgs = el.matches('img') ? [el] : el.querySelectorAll('img');
      boxes[id].loaded = [...imgs].filter(img => img.naturalWidth >= 40 && visible(img) &&
        rect(img).w >= 50 && rect(img).h >= 35).length;
    }
    stable = check => check.filter(id => {
      const el = elements.get(id);
      if (!el?.isConnected) return true;
      const now = rect(el);
      return Object.keys(now).some(k => Math.abs(now[k] - boxes[id].rect[k]) > 3) ||
        (el.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 320) !== boxes[id].text;
    });
    return { probes };
  });
}
