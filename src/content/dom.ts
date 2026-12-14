/**
 * DOM helpers for discovery: geometry, disclosure labels, protection rules.
 * Generic structure only — no site-specific selectors, no ad-network lists.
 */
import { redirectTarget } from '../shared/urls.ts';
import { sameSite } from '../shared/patterns.ts';
import { AD_INFO_ARIA, bareLabel, classifyLabel } from '../shared/labels.ts';
import type { EmbedKind } from '../shared/types.ts';

export const OVERLAY_TAG = 'winnow-overlay';

/**
 * Winnow's own host elements (overlay, picker, toast), known by identity: a page can create
 * elements with the same tag name to hide an ad from Winnow, so the tag proves nothing
 * (reviewer 3's M4).
 */
const OWN_UI = new WeakSet<Element>();
export function createOwnHost(): HTMLElement {
  const e = document.createElement(OVERLAY_TAG);
  OWN_UI.add(e);
  // Winnow's own text is English: a right-to-left page must not turn it round (round 8, N16).
  e.setAttribute('dir', 'ltr');
  e.setAttribute('lang', 'en');
  return e;
}
export function isOwnUi(el: Element): boolean {
  return OWN_UI.has(el);
}
/** `el` is or sits inside one of Winnow's own hosts. */
export function inOwnUi(el: Element): boolean {
  for (let e: Element | null = el; e; e = e.parentElement) if (OWN_UI.has(e)) return true;
  return false;
}

/** The language of an element's part of the page (its nearest `lang` attribute), or undefined. */
export function langOf(el: Element): string | undefined {
  return el.closest('[lang]')?.getAttribute('lang') || undefined;
}

export { classifyLabel, matchDisclosureSentence, matchLabel } from '../shared/labels.ts';

const collapse = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim();

/**
 * Text to test as a disclosure label, if `el` can be a label element: a leaf; a small inline
 * group of leaves (per-letter spans: <s>S</s><s>p</s>…); or a few children plus short own text.
 * Bounded work: never reads the text of a large subtree.
 */
export function labelText(el: Element): string | null {
  const t = rawLabelText(el);
  return t === null ? null : displayed(el, t);
}

function rawLabelText(el: Element): string | null {
  const n = el.childElementCount;
  if (n === 0) {
    const t = el.textContent ?? '';
    return t.length <= 60 ? t : null;
  }
  if (n <= 16) {
    let leaves = true;
    let texty = 0;
    for (const c of el.children) {
      if (c.childElementCount) leaves = false;
      if (c.textContent?.trim()) texty++;
    }
    // Text split over several leaf children ("S","p","o"… or "Ad"+"·"+"Sponsor") reads as one
    // label here. If a single child holds all of it, that child is the label, not this box
    // (a slot with an "Ad" caption and an iframe is not itself the caption).
    if (leaves && (texty > 1 || ownText(el).trim())) {
      if ((el.textContent ?? '').length > 60) return null;
      if (texty <= 1) return el.textContent ?? '';
      // Only the letters a reader sees: decoy letters hidden with CSS ("S<b hidden>x</b>ponsored")
      // are not part of the word.
      let t = '';
      for (const c of el.childNodes) {
        if (c.nodeType === Node.TEXT_NODE) t += c.nodeValue ?? '';
        else if (c instanceof Element && (typeof c.checkVisibility !== 'function' || c.checkVisibility())) t += c.textContent ?? '';
      }
      return t;
    }
  }
  if (n <= 3) {
    const own = ownText(el);
    return own.length <= 60 && own.trim() ? own : null;
  }
  return null;
}

/**
 * Text as a reader sees it: a word written backwards and turned round by CSS
 * (`unicode-bidi: bidi-override; direction: rtl`, "detomorP") reads "Promoted". The style is
 * read only for short text that is a label backwards and not forwards.
 */
function displayed(el: Element, t: string): string {
  const s = t.trim();
  if (!s || s.length > 24 || classifyLabel(s)) return t;
  const r = [...s].reverse().join('');
  if (!classifyLabel(r)) return t;
  const cs = getComputedStyle(el);
  return cs.direction === 'rtl' && cs.unicodeBidi.includes('bidi-override') ? r : t;
}

const NAV_CONTEXT = 'nav, [role=navigation], [role=menubar], [role=menu], [role=contentinfo], [role=tablist]';

/**
 * Heading text is a strong label only when it is a single bare disclosure word (labels.ts
 * `bareLabel`). A heading with more ("Sponsored content" over a media kit's price list,
 * "Sponsored by fantastic people") is at most a weak label: it then needs other-site evidence,
 * as "You may also like" does.
 */
export function headingLabel<T extends { strength: 'strong' | 'weak' }>(el: Element, m: T | null): T | null {
  if (!m || m.strength !== 'strong') return m;
  // A figure's caption describes an illustration ("Advertisement" under a sample in a media kit).
  if (el.closest('figcaption')) return { ...m, strength: 'weak' };
  const h = el.closest('h1, h2, h3, h4, h5, h6, [role=heading]');
  return h && !bareLabel(h.textContent ?? '') ? { ...m, strength: 'weak' } : m;
}

/** Inside navigation, a menu, or the page footer (not an article's own footer)? */
export function inNavigation(el: Element): boolean {
  if (el.closest(NAV_CONTEXT)) return true;
  const footer = el.closest('footer');
  return !!footer && !footer.closest('article, [role=article], section > article');
}

/**
 * Is this label just the text of a link or button ("Advertising" in a footer, "Partner
 * Content" in a menu)? Then it names a page, it doesn't disclose anything.
 */
export function isControlText(el: Element, label: string, strong = false): boolean {
  const ctl = el.closest('a[href], button, [role=button], [role=link], [role=menuitem], [role=tab], option, label');
  if (!ctl) return false;
  if (collapse(ctl.textContent).length > label.length + 6) return false;
  // A strong disclosure word on a control that goes nowhere ("Sponsored ⓘ" opening an
  // ad-info popover) is still the disclosure. A link to a page ("Advertising", "Partner
  // content" in a menu) or a tab/menu item names a page or a view, so it never counts.
  if (strong && !navigates(ctl) && !ctl.matches('[role=menuitem], [role=tab], option, label') && !ctl.closest('[role=menu], [role=menubar], [role=tablist], [role=listbox]')) return false;
  // Round 7: a card's kicker link (the slot that names the story's section, "Crime", "Travel")
  // that says "SPONSORED" instead marks a paid story, when the link goes to an ordinary section
  // (/travel), not to a page about sponsorship or advertising (/tag/sponsored, /advertise).
  if (strong && kickerDisclosure(ctl, label)) return false;
  // Round 7: a disclosure link whose accessible name says what it is ("Sponsored: learn about
  // this recommendation", "View Sponsored information or leave ad feedback"): the ad network's
  // own label, even though it links to the network's page about its ads.
  if (strong && disclosureName(ctl, label)) return false;
  return true;
}

export function disclosureName(ctl: Element, label: string): boolean {
  const name = (ctl.getAttribute('aria-label') ?? ctl.getAttribute('title') ?? '').trim();
  if (!name || name.length > 120) return false;
  if (AD_INFO_ARIA.test(name)) return true;
  const w = label.trim().toLowerCase();
  const n = name.toLowerCase();
  return n.startsWith(w) && /^\s*[:·|–—-]/.test(n.slice(w.length));
}

const ABOUT_ADS = /sponsor|promot|advert|partner|\bads?\b|anzeige|werbung|publicit|annonc|reklam|patrocin|pubblicit/i;

export function kickerDisclosure(ctl: Element, label: string): boolean {
  if (!ctl.matches('a[href]') || ctl.matches('[role=menuitem], [role=tab]') || ctl.closest('[role=menu], [role=menubar], [role=tablist], nav, header, footer')) return false;
  if (collapse(ctl.textContent).toLowerCase() !== label.toLowerCase()) return false;
  if (ctl.querySelector('img, picture, svg, h1, h2, h3, h4, h5, h6')) return false;
  const href = ctl.getAttribute('href') ?? '';
  if (ABOUT_ADS.test(decodeURIComponentSafe(href))) return false;
  // It sits in a card: an item that also holds another link (the story's own link).
  const card = ctl.closest('article, li, [role=article]') ?? ctl.parentElement?.parentElement?.parentElement ?? null;
  if (!card) return false;
  let others = 0;
  for (const a of card.querySelectorAll('a[href]')) if (a !== ctl && !ctl.contains(a)) others++;
  return others >= 1 && others <= 6;
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Does this control lead to another page (a real link), rather than open something in place? */
export function navigates(ctl: Element): boolean {
  const a = ctl.closest('a[href]');
  if (!a) return false;
  const href = (a.getAttribute('href') ?? '').trim();
  return !!href && !/^(javascript:|#)/i.test(href);
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function box(el: Element): Box {
  const r = el.getBoundingClientRect();
  // Round 7: an element with `display: contents` (a shop's wrapper around each product card)
  // has no box of its own; it takes the box around its children, as a reader sees it.
  if (r.width === 0 && r.height === 0 && el.firstElementChild && getComputedStyle(el).display === 'contents') {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    let n = 0;
    for (const c of el.children) {
      if (++n > 12) break;
      const cb = box(c);
      if (cb.w === 0 && cb.h === 0) continue;
      x1 = Math.min(x1, cb.x);
      y1 = Math.min(y1, cb.y);
      x2 = Math.max(x2, cb.x + cb.w);
      y2 = Math.max(y2, cb.y + cb.h);
    }
    if (x2 > x1) return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

export function viewport(): { w: number; h: number } {
  return { w: window.innerWidth || document.documentElement.clientWidth, h: window.innerHeight || document.documentElement.clientHeight };
}

export function docSize(): { w: number; h: number } {
  const d = document.documentElement;
  const b = document.body;
  return {
    w: Math.max(d.scrollWidth, b?.scrollWidth ?? 0, d.clientWidth),
    h: Math.max(d.scrollHeight, b?.scrollHeight ?? 0, d.clientHeight),
  };
}

/** Distance in px from the viewport (0 = intersecting). */
export function viewportDistance(b: Box): number {
  const v = viewport();
  if (b.y + b.h < 0) return -(b.y + b.h);
  if (b.y > v.h) return b.y - v.h;
  return 0;
}

/**
 * Can a person see this element? A disclosure label in a display:none / visibility:hidden
 * subtree (a template's spare "Sponsored" tag on every card) discloses nothing.
 */
export function shown(el: Element): boolean {
  if (typeof el.checkVisibility === 'function') return el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const cs = getComputedStyle(el);
  return cs.display !== 'none' && cs.visibility !== 'hidden';
}

export function isRendered(el: Element, b: Box = box(el)): boolean {
  if (b.w < 2 || b.h < 2) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
}

export function hostOfUrl(url: string | null | undefined, base = location.href): string {
  if (!url) return '';
  try {
    const u = new URL(url, base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname : '';
  } catch {
    return '';
  }
}

/**
 * The host a link leads to: its own host, or for a same-site redirector that carries the
 * destination in its query string (search results, click trackers), the destination's host.
 */
export function linkHost(href: string | null | undefined, base = location.href): string {
  if (!href) return '';
  try {
    const u = new URL(href, base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (sameSite(u.hostname, location.hostname)) return redirectTarget(u) ?? u.hostname;
    return u.hostname;
  } catch {
    return '';
  }
}

export function isOffsite(host: string): boolean {
  return !!host && !sameSite(host, location.hostname);
}

const STOP_TAGS = new Set(['HTML', 'BODY', 'MAIN']);
/**
 * Fields a person can fill in. A read-only or disabled field (a promo code shown in a box on a
 * sponsored carousel) holds nothing they typed.
 */
export const FORM_CONTROL =
  'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([type=reset]):not([readonly]):not([disabled]), textarea:not([readonly]):not([disabled]), select:not([disabled]), [contenteditable=""], [contenteditable=true]';
const NAV = 'nav, [role=navigation], [role=menubar], [role=search], [role=banner], [role=contentinfo]';
const INSIDE_NAV = 'nav, [role=navigation], [role=menubar], [role=search]';
const DIALOG = 'dialog, [role=dialog], [role=alertdialog], [aria-modal=true]';
const BUTTONS = 'button, [role=button], input[type=submit], input[type=button]';

/** Elements we never climb past while looking for a region. */
export function isStop(el: Element): boolean {
  if (STOP_TAGS.has(el.tagName)) return true;
  const role = el.getAttribute('role');
  if (role === 'main' || role === 'feed') return true;
  if (el === document.scrollingElement) return true;
  if (isOwnUi(el)) return true;
  return false;
}

/** Count matches of `sel` inside `el`, stopping at `max`. */
function countUpTo(el: Element, sel: string, max: number): number {
  let n = 0;
  for (const _ of el.querySelectorAll(sel)) if (++n >= max) break;
  return n;
}

/**
 * Is a `role=dialog` (or `<dialog>`, `aria-modal`) element shown as a dialog? Sites also put
 * the role on page furniture that only becomes a dialog on small screens: a shop's filter
 * column (Amazon's left rail, 9,000 px tall, with sponsored slots in it) is `role=dialog` for
 * its mobile drawer. A dialog overlays the page (fixed or absolute, or a `<dialog>` element)
 * or is no taller than the screen; a static block taller than a screen and a half is a column
 * of the page, whatever its role says.
 */
function realDialog(d: Element): boolean {
  // A dialog nobody can see (an ad-feedback popover waiting in the markup) is not one.
  if (typeof d.checkVisibility === 'function' && !d.checkVisibility()) return false;
  const db = box(d);
  if (db.w < 2 || db.h < 2) return false;
  if (d.tagName === 'DIALOG') return true;
  const pos = getComputedStyle(d).position;
  if (pos === 'fixed' || pos === 'absolute' || pos === 'sticky') return true;
  return db.h <= viewport().h * 1.5;
}

/**
 * A dialog, modal, alert or consent-style box: structural, language-independent.
 * <dialog>, role=dialog/alertdialog, aria-modal, or (inside) one of those; or a fixed/sticky
 * box with two or more buttons and no other-site frame (cookie banners, sign-in prompts,
 * "Start training" trainers). Ad interstitials are frames with at most a close button.
 */
export function isDialogLike(el: Element, fixed: boolean): boolean {
  const around = el.closest(DIALOG);
  if (around && realDialog(around)) return true;
  for (const d of el.querySelectorAll(DIALOG)) if (realDialog(d)) return true;
  if (fixed && countUpTo(el, BUTTONS, 2) >= 2) {
    for (const f of el.querySelectorAll('iframe')) if (isOffsite(hostOfUrl(f.getAttribute('src')))) return false;
    return true;
  }
  return false;
}

/**
 * A same-site, navigation-like list of short links: menus, footers, "More from …" columns.
 * Four or more links, three quarters on this site, short link texts, and most of the text
 * is link text.
 */
export function isLinkList(el: Element): boolean {
  const links = el.matches('a[href]') ? [] : [...el.querySelectorAll('a[href]')].slice(0, 120);
  if (links.length < 4) return false;
  let same = 0;
  let linkChars = 0;
  for (const a of links) {
    const host = hostOfUrl(a.getAttribute('href'));
    if (!host || !isOffsite(host)) same++;
    linkChars += collapse(a.textContent).length;
  }
  if (same / links.length < 0.75) return false;
  if (linkChars / links.length > 34) return false;
  const total = collapse((el as HTMLElement).innerText ?? el.textContent).length || 1;
  return linkChars / total >= 0.6;
}

/** Inside the running text of an article: between paragraphs of prose. */
export function inArticleFlow(el: Element): boolean {
  const p = el.parentElement;
  if (!p) return false;
  const now = performance.now();
  const m = flowMemo.get(p);
  if (m && now - m.at < 500) return m.v;
  let prose = 0;
  let v = false;
  for (const c of p.children) {
    if (c.tagName === 'P' && (c.textContent ?? '').length > 60 && ++prose >= 2) {
      v = true;
      break;
    }
  }
  flowMemo.set(p, { at: now, v });
  return v;
}
const flowMemo = new WeakMap<Element, { at: number; v: boolean }>();

/** Consent wording, as an extra (not the only) protection for fixed boxes. */
const CONSENT_TEXT = /\b(cookies?|consent|gdpr|ccpa|privacy (settings|preferences|choices)|your privacy|accept all|reject all|manage (cookies|preferences|options)|partners|datenschutz|einwilligung|confidentialité|privacidad)\b/i;

export interface ProtectReason {
  reason: string;
}

/**
 * Code-enforced protection: whatever the model says, these are never hidden (and never
 * sent to the model). Returns a reason string or null. See also shared/policy.ts. `ownsLabel`: the region is the unit of its own strong
 * disclosure label (a sponsored product row whose title, rating and price are all links): the
 * label condemns it, so the link-list guard (meant for menus and link farms) does not apply.
 */
/** Has the page switched its own scrolling off (overflow hidden or clip on the root or body)? */
export function scrollLocked(): boolean {
  const o = (e: Element | null) => (e ? getComputedStyle(e).overflowY : '');
  return [o(document.documentElement), o(document.body)].some((x) => x === 'hidden' || x === 'clip') || document.body?.style.position === 'fixed';
}

export function protectedReason(el: Element, b: Box = box(el), fixed = false, ownsLabel = false, label: Element | null = null): string | null {
  if (isStop(el)) return 'page root';
  if (inOwnUi(el)) return 'own ui';
  const v = viewport();
  const doc = docSize();
  if (!fixed) {
    if (b.w * b.h > 0.4 * doc.w * doc.h && b.h > v.h * 0.8) return 'most of the page';
    if (b.h > v.h * 2.2 && el.tagName !== 'IFRAME') return 'taller than two screens';
  }
  if (el.querySelector('h1') || el.tagName === 'H1') return 'contains page heading';
  if (el.matches(NAV) || el.querySelector(NAV) || el.closest(INSIDE_NAV)) return 'site navigation';
  if (isDialogLike(el, fixed)) return 'dialog';
  // An overlay over most of the screen while the page's own scrolling is switched off (an
  // interstitial): hiding it would leave a page that cannot be scrolled, and restoring the
  // scroll would mean changing the page's own styles. Left alone (round 7, tester).
  if (fixed && b.w * b.h > 0.4 * v.w * v.h && scrollLocked()) return 'interstitial (page scrolling is switched off)';
  if (fixed && CONSENT_TEXT.test(el.textContent?.slice(0, 2000) ?? '')) return 'consent box';
  if (el.matches(FORM_CONTROL) || el.querySelector(FORM_CONTROL)) return 'form';
  if ((el.matches('video, audio') || el.querySelector('video, audio')) && !(ownsLabel && label && playerIsPartOfUnit(el, label))) return 'media player';
  const active = document.activeElement;
  if (active && active !== document.body && (el === active || el.contains(active))) return 'focused';
  if (el.matches('main, [role=main]') || el.querySelector('main, [role=main]')) return 'main content';
  if (!ownsLabel && isLinkList(el)) return 'link list';
  return null;
}

// A player and its label lose all geometry once their unit has display:none. Remember
// only an affirmative, measured result and invalidate it on replacement or reparenting.
const measuredMedia = new WeakMap<Element, Element[]>();
function mediaPath(unit: Element, label: Element, players: Element[]): Element[] {
  const nodes: Element[] = [];
  for (const item of [label, ...players]) {
    for (let p: Element | null = item; p && p !== unit; p = p.parentElement) nodes.push(p);
    nodes.push(unit);
  }
  return nodes;
}

/**
 * In a unit that owns its disclosure label, is every video or audio player part of the advert?
 * A sponsored brand's clip next to its product card ("Sponsored" under both) is: the label sits
 * outside the player's own box and the players fill at most 60% of the unit. A "Sponsored"
 * badge drawn over a video (an ad break inside the site's own player) sits inside the
 * player's box: that region stays a player, and the player stays.
 */
export function playerIsPartOfUnit(unit: Element, label: Element): boolean {
  if (unit.matches('video, audio')) return false;
  const players = [...unit.querySelectorAll('video, audio')];
  if (!players.length || players.length > 4 || !unit.contains(label)) return false;
  const u = box(unit);
  if (!u.w || !u.h) {
    const previous = measuredMedia.get(unit);
    if (!previous || unit.getAttribute('data-winnow') !== 'hide') return false;
    const path = mediaPath(unit, label, players);
    return previous.length === path.length && previous.every((node, i) => node === path[i]);
  }
  measuredMedia.delete(unit);
  const lb = box(label);
  let area = 0;
  for (const p of players) {
    const pb = box(p);
    area += pb.w * pb.h;
    // The player's own box: the wrappers that are no bigger than the video itself.
    let own: Element = p;
    for (let q = p.parentElement; q && q !== unit; q = q.parentElement) {
      const qb = box(q);
      if (qb.w <= pb.w * 1.15 + 8 && qb.h <= pb.h * 1.15 + 8) own = q;
      else break;
    }
    if (own.contains(label)) return false;
    const overlaps = lb.x < pb.x + pb.w && lb.x + lb.w > pb.x && lb.y < pb.y + pb.h && lb.y + lb.h > pb.y;
    if (overlaps) return false;
  }
  if (area > 0.6 * u.w * u.h) return false;
  measuredMedia.set(unit, mediaPath(unit, label, players));
  return true;
}

/** Standard display-ad slot sizes (IAB). A generic geometric signal, not a list of advertisers. */
const AD_SIZES: [number, number][] = [
  [728, 90], [970, 90], [970, 250], [300, 250], [336, 280], [300, 600], [160, 600], [120, 600], [320, 50], [320, 100], [300, 50], [468, 60], [250, 250], [200, 200], [300, 1050], [980, 120], [930, 180],
];

export function isAdShaped(b: Box): boolean {
  const w = Math.round(b.w);
  const h = Math.round(b.h);
  return AD_SIZES.some(([aw, ah]) => Math.abs(w - aw) <= 6 && Math.abs(h - ah) <= 6);
}

/** Readable class/id tokens; drops hashed/generated names. */
export function nameTokens(el: Element, max = 6): string[] {
  const raw = `${typeof el.className === 'string' ? el.className : el.getAttribute('class') ?? ''} ${el.id}`;
  const out: string[] = [];
  for (const piece of raw.split(/[\s_\-:.]+/)) {
    for (const t of piece.split(/(?<=[a-z])(?=[A-Z])/)) {
      const tok = t.toLowerCase();
      if (tok.length < 2 || tok.length > 20) continue;
      if (!/^[a-z]+\d{0,2}$/.test(tok)) continue;
      if (!/[aeiouy]/.test(tok) && tok.length > 3) continue;
      if (!out.includes(tok)) out.push(tok);
      if (out.length >= max) return out;
    }
  }
  return out;
}

/** Shape signature used to detect repeated siblings (feed/list cards). */
export function shapeKey(el: Element): string {
  const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter((c) => c && !/\d{3,}/.test(c)).sort().slice(0, 2).join('.') : '';
  return `${el.tagName}.${cls}`;
}

export function ownText(el: Element): string {
  let s = '';
  for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE) s += n.nodeValue;
  return s;
}

/**
 * Yield to the browser between work slices.
 *
 * `scheduler.yield()` continuations run ahead of ordinary tasks, and back-to-back slices
 * starve rendering: Chrome only forces a frame after ~100 ms (perf traces showed 83–108 ms
 * frame gaps at the start of every scan, with no long task). So we track when the last frame
 * was drawn and, once one is overdue (> FRAME_DUE_MS), wait for the next animation frame before
 * continuing. Hidden tabs draw no frames: there a short timeout stands in.
 */
let lastFrame = 0;
/** A frame is overdue this long after the last one (one 60 Hz frame plus a slice). */
const FRAME_DUE_MS = 14;
let frameWatch = false;
function watchFrames(): void {
  if (frameWatch) return;
  frameWatch = true;
  requestAnimationFrame(() => {
    lastFrame = performance.now();
    frameWatch = false;
  });
}
const plainYield: () => Promise<void> = (() => {
  const sched = (globalThis as unknown as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (sched?.yield) return () => sched.yield!();
  return () => new Promise<void>((r) => setTimeout(r, 0));
})();
// One wait shared by every caller. Several loops yield at once (discovery's walk, the pump,
// collapse batches); when only the one that noticed the overdue frame waited, the others kept
// running on `scheduler.yield()` and the frame still came only after Chrome's ~100 ms
// starvation limit (r6 item 3: 26 such gaps on the link farm).
let frameWait: Promise<void> | null = null;
/** Is a frame overdue (work should wait for one before it starts another slice)? */
export function frameDue(): boolean {
  watchFrames();
  return !!frameWait || (!!lastFrame && performance.now() - lastFrame > FRAME_DUE_MS && document.visibilityState === 'visible');
}
export function yieldToMain(): Promise<void> {
  const now = performance.now();
  if (!lastFrame) lastFrame = now;
  watchFrames();
  if (frameWait) return frameWait;
  if (now - lastFrame > FRAME_DUE_MS && document.visibilityState === 'visible') {
    frameWait = new Promise<void>((resolve) => {
      let done = false;
      const go = (drawn: boolean) => {
        if (done) return;
        done = true;
        frameWait = null;
        // Only a frame that was drawn resets the clock: after the fallback (an occluded
        // window draws none) the next yield waits again rather than running on.
        if (drawn) lastFrame = performance.now();
        resolve();
      };
      requestAnimationFrame(() => setTimeout(() => go(true), 0));
      setTimeout(() => go(false), 100);
    });
    return frameWait;
  }
  return plainYield();
}

/** Generic placeholder titles that say nothing about a frame. */
const EMPTY_TITLE = /^(iframe|frame|blank|empty|untitled|about:blank|safeframe( container)?|\s*)$/i;

/**
 * What a frame's title/aria-label says it is. Generic words, not site names: "3rd party ad
 * content" → ad; "YouTube video player", "Podcast" → media; "X Post", "Instagram embed" →
 * social; "Map of …" → map; "Comments powered by …" → comments; anything else → other.
 */
export function classifyEmbed(title: string): EmbedKind | null {
  const t = title.replace(/\s+/g, ' ').trim();
  if (EMPTY_TITLE.test(t)) return null;
  const w = t.toLowerCase().replace(/[_-]+/g, ' ');
  // A podcast or programme title can itself mention advertising.
  if (/\b(?:podcast|episode|playlist|audio player|video player|music player)\b/.test(w)) return 'media';
  if (/\b(ads?|advert|advertisement|advertising|sponsored|ad content|ad frame|ad slot)\b/.test(w)) return 'ad';
  // "Werbung", "Publicité", "広告"… : any disclosure word from the label vocabulary.
  if (classifyLabel(t)?.strength === 'strong' || /^(werbung|reklame|reklama|annonce|anuncio|annuncio|реклама)$/i.test(t)) return 'ad';
  if (/\b(video|player|youtube|vimeo|podcast|audio|spotify|soundcloud|stream|livestream|music|playlist|episode)\b/.test(w)) return 'media';
  if (/\b(maps?|directions|location|route|street view)\b/.test(w)) return 'map';
  if (/\b(comments?|discussion|replies|forum|disqus)\b/.test(w)) return 'comments';
  if (/\b(tweet|post|posts|instagram|facebook|tiktok|bluesky|mastodon|threads|reddit|linkedin|social|embed|status)\b/.test(w)) return 'social';
  return 'other';
}

/** Class/id tokens that name an ad slot. Generic naming conventions, not a selector list. */
/**
 * Class/id tokens that name an ad slot. Plain words, plus "dfp" and "gpt" (Google's ad-serving
 * libraries, used in publishers' slot ids such as "div-gpt-ad-…"): the only product names.
 */
const AD_NAME_TOKENS = new Set(['ad', 'ads', 'advert', 'adverts', 'advertisement', 'adslot', 'adunit', 'adbox', 'adcontainer', 'adwrapper', 'sponsor', 'sponsored', 'dfp', 'gpt', 'adsense', 'billboard', 'leaderboard', 'skyscraper', 'mpu']);

/**
 * Words that, joined to an ad word in one class name, make it a name for content about ads or
 * for a ranking, not for a slot: `category-ads`, `tag-sponsored`, `leaderboard-row`,
 * `billboard-item` (a chart), `ad-card-demo` (round 6, checker 5).
 */
const CONTENT_PARTS = new Set(['category', 'categories', 'cat', 'tag', 'tags', 'topic', 'topics', 'filter', 'filters', 'facet', 'chip', 'rank', 'ranking', 'rankings', 'standings', 'score', 'scores', 'chart', 'charts', 'song', 'songs', 'track', 'tracks', 'hot', 'team', 'demo', 'example', 'docs', 'swatch', 'archive', 'term', 'glossary', 'skill', 'skills', 'status', 'flair', 'user', 'profile']);
/** IAB size names double as ranking names; with these parts they are a table, not a slot. */
const SIZE_NAMES = new Set(['leaderboard', 'billboard', 'skyscraper']);
const ROW_PARTS = new Set(['row', 'rows', 'entry', 'entries', 'item', 'items', 'table', 'position', 'player', 'players', 'name', 'list']);

export function hasAdName(...els: (Element | null | undefined)[]): boolean {
  for (const el of els) {
    if (!el) continue;
    const raw = `${typeof el.className === 'string' ? el.className : el.getAttribute('class') ?? ''} ${el.id}`;
    let n = 0;
    for (const word of raw.split(/\s+/)) {
      if (!word || ++n > 12) continue;
      const parts = word.split(/[_\-:.]+|(?<=[a-z])(?=[A-Z])/).map((t) => t.toLowerCase()).filter(Boolean);
      if (!parts.some((t) => AD_NAME_TOKENS.has(t))) continue;
      if (parts.some((t) => CONTENT_PARTS.has(t))) continue;
      if (parts.some((t) => ROW_PARTS.has(t)) && parts.every((t) => !AD_NAME_TOKENS.has(t) || SIZE_NAMES.has(t))) continue;
      return true;
    }
  }
  return false;
}
