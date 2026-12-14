// Measurement only. Install before navigation in a debug-mode corpus run.
import path from 'node:path';
import { sameSite, siteKey } from '../../src/shared/patterns.ts';

export function observeMergedRows(eventLimit = 16) {
  if (window !== top) return;
  const state = 'data-winnow', candidate = 'data-winnow-cand';
  const rows = new Map();
  let overflow = false;
  const now = () => Math.round(performance.now());
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

  // Never depend on layout or innerText while hidden. Do not copy URL paths,
  // query strings, form values, scripts or page HTML into the evidence.
  function read(el) {
    const links = [], controls = [], text = [], outside = [], headings = [];
    let truncated = false, nodes = 0;
    function add(list, value, limit) {
      if (!value) return;
      if (list.length < limit) list.push(value);
      else truncated = true;
    }
    function visit(n, link, depth) {
      if (++nodes > 3000 || depth > 80) { truncated = true; return; }
      if (n.nodeType === 3) {
        const t = clean(n.data);
        if (t.length > 500) truncated = true;
        add(text, t.slice(0, 500), 300);
        if (link) link.text = clean(link.text + ' ' + t.slice(0, 500)).slice(0, 300);
        else add(outside, t.slice(0, 500), 80);
        return;
      }
      if (n.nodeType !== 1 || n.matches('script,style,noscript,template,textarea,[contenteditable]')) return;
      const name = clean(n.getAttribute('aria-label') || n.getAttribute('alt') || n.getAttribute('title')).slice(0, 120);
      if (n.matches('a[href],area[href]')) {
        let host = '';
        try {
          const u = new URL(n.getAttribute('href'), document.baseURI);
          if (u.protocol === 'http:' || u.protocol === 'https:') host = u.hostname;
        } catch {}
        link = { host, name, text: '' };
        add(links, link, 100);
      }
      if (n.matches('img,svg') && name) {
        add(text, name, 300);
        if (link && !link.name) link.name = name;
        if (!link) add(outside, name, 80);
      }
      if (n.matches('button,[role=button],input:not([type=hidden]),select,form,video,audio,iframe,nav'))
        add(controls, { tag: n.tagName, name: name || clean(n.textContent).slice(0, 100) }, 30);
      if (!link && n.matches('h1,h2,h3,h4,h5,h6,[role=heading]')) add(headings, clean(n.textContent).slice(0, 150), 30);
      for (const root of [n, n.shadowRoot]) {
        if (!root) continue;
        for (const child of root.childNodes) {
          visit(child, link, depth + 1);
          if (nodes > 3000) return;
        }
      }
    }
    visit(el, null, 0);
    const full = text.join(' | '), extra = outside.join(' | ');
    return { text: full.slice(0, 6000), outside: extra.slice(0, 1500), links, controls, headings,
      truncated: truncated || full.length > 6000 || extra.length > 1500 };
  }

  function record(el, row, phase) {
    const data = read(el);
    const key = JSON.stringify(data);
    if (phase === 'change' && key === row.last) return;
    if (row.events.length >= (Number.isInteger(eventLimit) && eventLimit > 0 ? Math.min(eventLimit, 64) : 16)) { row.overflow = true; return; }
    row.last = key;
    row.events.push({ phase, ms: now(), ...data });
  }

  function track(el) {
    if (rows.size >= 100) { overflow = true; return; }
    const row = { id: rows.size, tag: el.tagName, events: [], active: false, applications: 0 };
    rows.set(el, row);
    row.observer = new MutationObserver(() => {
      if (row.active && !row.overflow) record(el, row, 'change');
    });
    row.observer.observe(el, { subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ['href', 'alt', 'aria-label', 'title'] });
    return row;
  }

  const observer = new MutationObserver((batch) => {
    // Replay oldValue backwards. Even a hide removed in this very batch counts.
    // A synchronous lift/restore (asShown) is not a visible release.
    const changes = new Map();
    for (const m of batch) {
      if (!changes.has(m.target)) changes.set(m.target, []);
      changes.get(m.target).push(m);
    }
    for (const [el, mutations] of changes) {
      let c = el.getAttribute(candidate), v = el.getAttribute(state);
      const hidden = () => c === 'merged-list' && (v === 'hide' || v === 'hold');
      const active = hidden();
      let applied = false;
      for (let i = mutations.length - 1; i >= 0; i--) {
        const m = mutations[i];
        if (hidden()) applied = true;
        if (m.attributeName === candidate) c = m.oldValue;
        else v = m.oldValue;
      }
      const row = rows.get(el) || (applied && track(el));
      if (!row) continue;
      if (!row.active && applied) {
        row.applications++;
        record(el, row, active ? 'apply' : 'transient');
      }
      if (row.active && !active) record(el, row, 'release');
      row.active = active;
    }
  });
  observer.observe(document, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: [state, candidate] });

  window.__mergedAudit = {
    element: (id) => [...rows.keys()][id],
    read,
    finish(indices) {
      observer.disconnect();
      // Also capture final merged decisions if a marker was missing.
      for (const i of indices) {
        const el = document.querySelector('[data-winnow-dump="' + i + '"]');
        if (el && !rows.has(el)) track(el);
      }
      const result = [];
      for (const [el, row] of rows) {
        row.observer.disconnect();
        const i = el.isConnected ? el.getAttribute('data-winnow-dump') : null;
        const finalIndex = i !== null && indices.includes(Number(i)) ? Number(i) : null;
        const { observer: _, last, ...fields } = row;
        result.push({ ...fields, finalIndex, connected: el.isConnected,
          visibleAtEnd: el.isConnected && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
          end: read(el) });
      }
      return { version: 1, host: location.hostname, overflow, rows: result };
    },
  };
}

export function evidence(s, host) {
  const reasons = [];
  const own = s.links.filter((l) => l.host && sameSite(l.host, host));
  if (own.length) reasons.push('same-site link');
  if (s.links.some((l) => !l.host)) reasons.push('unknown destination');
  if (s.controls.length) reasons.push('control or embed');
  if (s.headings.length) reasons.push('heading outside link');
  if (s.outside) reasons.push('text outside links');
  const stem = siteKey(host).split('.')[0].toLowerCase();
  if (stem.length >= 4 && s.text.toLowerCase().includes(stem)) reasons.push('publisher name');
  if (!s.links.length || !s.text || s.truncated) reasons.push('incomplete evidence');
  return reasons;
}

export async function finishMerged(page, rec) {
  const hides = rec.hides.filter((h) => h.rule === 'merged');
  try {
    rec.mergedAudit = await page.evaluate((indices) => window.__mergedAudit.finish(indices), hides.map((h) => h.i));
    for (const row of rec.mergedAudit.rows) {
      const h = hides.find((h) => h.i === row.finalIndex);
      if (!h) continue;
      h.mergedId = row.id;
      const s = row.events.find((e) => e.phase !== 'release' && (e.text || e.links.length)) ?? row.end;
      if (!h.text) h.text = s.text.slice(0, 300);
      const hosts = s.links.map((l) => l.host).filter((host) => host && !sameSite(host, rec.mergedAudit.host));
      h.links ??= { total: s.links.length, offsite: hosts.length, hosts: [...new Set(hosts)].slice(0, 3) };
    }
  } catch (e) {
    rec.mergedAudit = { version: 1, rows: [], error: String(e.message).split('\n')[0].slice(0, 150) };
  }
}

// Only after stop. Use the original DOM object even if the dump index was
// removed or reused. A later picture never substitutes for the hide evidence.
export async function cropMerged(page, rec, dir, limit) {
  // Prioritise final hides over released rows when the crop budget is tight.
  const rows = rec.mergedAudit.rows.toSorted((a, b) => Number(a.finalIndex === null) - Number(b.finalIndex === null));
  for (const row of rows) {
    if (!row.applications && row.finalIndex === null) continue;
    if (!row.connected) { row.cropStatus = 'detached'; continue; }
    if (limit-- <= 0) { row.cropStatus = 'budget'; continue; }
    const file = row.finalIndex === null ? `${rec.idx}-ever-${row.id}.jpg` : `${rec.idx}-${row.finalIndex}.jpg`;
    let handle;
    try {
      handle = await page.evaluateHandle((id) => window.__mergedAudit.element(id), row.id);
      const el = handle.asElement();
      if (!el || !(await el.evaluate((e) => e.isConnected))) { row.cropStatus = 'detached'; continue; }
      const box = await el.boundingBox();
      row.cropBox = box && { width: Math.round(box.width), height: Math.round(box.height) };
      if (!box?.width || !box.height) { row.cropStatus = 'zero-size'; continue; }
      if (box.width * box.height > 4000000 || box.height > 8000) { row.cropStatus = 'oversize'; continue; }
      await el.scrollIntoViewIfNeeded({ timeout: 1500 });
      const check = await el.evaluate((e) => {
        const b = e.getBoundingClientRect();
        const x = (Math.max(0, b.left) + Math.min(innerWidth, b.right)) / 2;
        const y = (Math.max(0, b.top) + Math.min(innerHeight, b.bottom)) / 2;
        const top = document.elementFromPoint(x, y);
        return { data: window.__mergedAudit.read(e), coveredBy: top && e.contains(top) ? null : top?.tagName || 'offscreen' };
      });
      row.coveredBy = check.coveredBy;
      row.matchesEvent = row.events.findIndex(({ phase, ms, ...s }) => JSON.stringify(s) === JSON.stringify(check.data));
      await el.screenshot({ path: path.join(dir, file), type: 'jpeg', quality: 65, scale: 'css', timeout: 2500 });
      row.crop = file;
      row.cropStatus = 'saved';
      const h = rec.hides.find((h) => h.mergedId === row.id);
      if (h) h.crop = file;
    } catch (e) {
      row.cropStatus = 'failed';
      row.cropError = String(e.message).split('\n')[0].slice(0, 150);
    } finally {
      await handle?.dispose().catch(() => {});
    }
  }
}
