/**
 * Units drawn by several web components (round 9, F12).
 *
 * Discovery enters open shadow roots of any depth, and a card that is the whole of one root is
 * found there like any other (discover.ts, shadowHostFor). This file is for the other shape: the
 * disclosure label is drawn by one component and the picture and link of the same card by
 * another, so no single root holds the unit. The label's unit is then looked for up through the
 * hosts, in the tree as it is drawn, and accepted only when it is plainly one card: one label,
 * links that leave the site, no form, player, frame or long text.
 */
import { box, classifyLabel, docSize, inNavigation, isOffsite, labelText, langOf, linkHost, shown, viewport } from './dom.ts';

/** The parent in the tree as drawn: an element's parent, or the host of the root it tops. */
export function composedParent(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const r = el.parentNode;
  return r instanceof ShadowRoot ? r.host : null;
}

export function composedContains(outer: Element, el: Element): boolean {
  for (let p: Element | null = el; p; p = composedParent(p)) if (p === outer) return true;
  return false;
}

/** `el` and what it draws, nested open shadow roots included, up to `max` elements (null: more). */
function drawn(el: Element, max: number): Element[] | null {
  const out: Element[] = [];
  const stack: (Element | ShadowRoot)[] = [el];
  while (stack.length) {
    const n = stack.pop()!;
    if (n instanceof Element) {
      if (/^(STYLE|SCRIPT|TEMPLATE|NOSCRIPT)$/.test(n.tagName)) continue;
      out.push(n);
      if (out.length > max) return null;
      if (n.shadowRoot) stack.push(n.shadowRoot);
    }
    for (let c = n.lastElementChild; c; c = c.previousElementSibling) stack.push(c);
  }
  return out;
}

export interface ComposedFacts {
  text: string;
  images: number;
  links: { total: number; offsite: number; hosts: string[]; distinct: number; siteTargets: number };
}

const ownWords = (el: Element) => {
  let t = '';
  for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE) t += ` ${n.nodeValue ?? ''}`;
  return t;
};

/** What a composed unit shows, for its description (describe.ts). */
export function composedFacts(el: Element): ComposedFacts {
  const all = drawn(el, 400) ?? [];
  const hosts = new Set<string>();
  const pages = new Set<string>();
  let total = 0;
  let offsite = 0;
  let images = 0;
  let text = '';
  for (const e of all) {
    if (text.length < 1200) text += ownWords(e);
    if (e.tagName === 'IMG') images++;
    if (!e.matches('a[href]')) continue;
    const href = e.getAttribute('href');
    const h = linkHost(href);
    if (!h) continue;
    total++;
    if (isOffsite(h)) {
      offsite++;
      hosts.add(h);
    } else {
      try {
        pages.add(new URL(href!, location.href).pathname);
      } catch {
        /* unparsable: counted in total only */
      }
    }
  }
  return { text: text.replace(/\s+/g, ' ').trim(), images, links: { total, offsite, hosts: [...hosts].slice(0, 3), distinct: hosts.size, siteTargets: pages.size } };
}

/** The card a label drawn in a component of its own belongs to, or null. */
export function composedUnit(label: Element): Element | null {
  const v = viewport();
  const d = docSize();
  for (let p: Element | null = label, i = 0; p && i < 40; p = composedParent(p), i++) if (inNavigation(p)) return null;
  let crossed = false;
  let unit: Element | null = null;
  let parts: Element[] = [];
  let cur = label;
  for (let i = 0; i < 16; i++) {
    const p = composedParent(cur);
    if (!p || p === document.body || p === document.documentElement) break;
    const b = box(p);
    if (b.h > v.h * 0.9 || b.w * b.h > 0.15 * d.w * d.h) break;
    if (cur.parentElement !== p) crossed = true;
    if (unit) {
      // The unit's own wrappers and host (the same box, nothing more in it) go with it.
      const u = box(unit);
      const more = drawn(p, 400);
      const adds = !more || more.some((e) => !parts.includes(e) && e !== p && (e.matches('a[href], img, iframe, video') || ownWords(e).trim()));
      if (adds || b.w > u.w * 1.15 + 24 || b.h > u.h * 1.15 + 32) break;
      unit = p;
      parts = more!;
    } else if (b.w >= 120 && b.h >= 48) {
      const all = drawn(p, 400);
      if (!all) break;
      if (all.some((e) => e.tagName === 'IMG') && all.some((e) => e.matches('a[href]'))) {
        unit = p;
        parts = all;
      }
    }
    cur = p;
  }
  if (!unit || !crossed) return null;
  if (parts.some((e) => e.matches('form, input:not([type=hidden]), select, textarea, video, audio, iframe, object, embed, nav, table'))) return null;
  let labels = 0;
  for (const e of parts) {
    const t = labelText(e);
    if (t?.trim() && classifyLabel(t, langOf(e))?.strength === 'strong' && shown(e)) labels++;
  }
  if (labels !== 1) return null;
  const f = composedFacts(unit);
  if (f.text.length > 500 || !f.links.total) return null;
  // The trained label gate cannot read such a unit, so the evidence asked for is plain: most of
  // its links leave the site, and it leads to at most one page of the site.
  return f.links.offsite / f.links.total >= 0.5 && f.links.siteTargets <= 1 ? unit : null;
}
