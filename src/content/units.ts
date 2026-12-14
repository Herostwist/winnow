/**
 * Which unit does a disclosure label belong to?
 *
 * A short visible "Sponsored" / "Anzeige" badge is the publisher telling the reader that one
 * thing is paid: a product card, a search result, a carousel, a story teaser. The unit is the
 * repeated item the label sits in (a card among cards, a result among results), or, where the
 * label stands alone, the tight block it captions. Three generic rules decide it:
 *
 *  - climb from the label while the parent holds no OTHER disclosure label (a parent with two
 *    labels is a list of paid items or a mixed row, and the unit is below it);
 *  - stop at the first ancestor that is a repeated item: two or more siblings of the same tag
 *    and about the same width (cards in a grid, results in a list, stories in a column);
 *  - never past a screen-sized box, and a repeated ancestor that holds other lists of links
 *    counts only when the label is its heading (at the top), as on a sponsored carousel.
 *
 * Structure only: no site names, no selectors. Shared by discovery (which region to propose)
 * and description (does this region own its label: `facts.labelUnit`).
 */
import { box, docSize, isOffsite, isStop, shapeKey, viewport, type Box } from './dom.ts';
import { splitCheckout, shopCardAround, shopDisclosure } from './shop.ts';
import { bannerPicture, picturePart } from './furniture.ts';
import { pairedProduct, withPaidVideo } from './paidVideo.ts';
import { onlyReadOn } from '../shared/labels.ts';

const HEAD = 'h1, h2, h3, h4, h5, h6, [role=heading]';
const tag = (e: Element) => `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/)[0] : ''}`;

/** Disclosure label elements seen by discovery in this document (pruned as nodes leave). */
const known = new Set<Element>();

/** Labels in the order noted (memos read only what is new); reset when `known` is pruned. */
let knownList: Element[] = [];
let knownEpoch = 0;
/** Prune when the set reaches this size; it doubles past what survives a prune, so a page with
 * thousands of connected labels prunes now and then, not on every new label (each prune makes
 * every memo start over, which on a 3,000-label link farm was quadratic: r6 item 3). */
let pruneAt = 600;

export function noteLabel(el: Element): void {
  if (known.has(el)) return;
  known.add(el);
  knownList.push(el);
  if (known.size > pruneAt) {
    let gone = 0;
    for (const l of known) if (!l.isConnected) (known.delete(l), gone++);
    if (gone) {
      knownList = [...known];
      knownEpoch++;
    }
    pruneAt = Math.max(600, known.size * 2);
  }
}

export function knownLabels(): ReadonlySet<Element> {
  return known;
}

function docArea(): number {
  const d = docSize();
  return d.w * d.h;
}

/** Nearest element that contains both. */
function common(a: Element, b: Element): Element | null {
  for (let p: Element | null = a; p; p = p.parentElement) if (p.contains(b)) return p;
  return null;
}

/** Are `a` and `b` alike as items of one row or list: same tag, similar width, height within 3×? */
function alikeItems(a: Element, b: Element): boolean {
  if (a.tagName !== b.tagName) return false;
  const x = box(a);
  const y = box(b);
  if (x.w < 2 || y.w < 2) return false;
  if (Math.abs(x.w - y.w) > Math.max(24, Math.max(x.w, y.w) * 0.4)) return false;
  return Math.max(x.h, y.h) <= 3 * Math.max(1, Math.min(x.h, y.h)) + 16;
}

const PICTURE = 'img, picture, video, iframe, svg image, [style*="background-image"]';
/** `el` or its own open shadow root (a web component's card) has a match for `sel`. */
const has = (el: Element, sel: string) => !!el.querySelector(sel) || !!el.shadowRoot?.querySelector(sel);
const hasPicture = (el: Element) => el.matches(PICTURE) || has(el, PICTURE);

/** Cards of one row each carry a picture, or each a heading; a card's text blocks do not. */
function sameItemShape(a: Element, b: Element): boolean {
  return (hasPicture(a) && hasPicture(b)) || (hasHeading(a) && hasHeading(b));
}

/** Do labels `a` and `b` sit in different look-alike children of their common ancestor `c`? */
function splitsItems(c: Element, a: Element, b: Element): boolean {
  let ca: Element | null = null;
  let cb: Element | null = null;
  for (const k of c.children) {
    if (k === a || k.contains(a)) ca = k;
    if (k === b || k.contains(b)) cb = k;
  }
  if (!ca || !cb || ca === cb) return true;
  return alikeItems(ca, cb);
}

/**
 * Does `p` hold a disclosure label other than `label`? Two labels in one small badge cluster
 * ("Ad · Sponsored", a visible label plus its hover twin) are one label.
 */
export function holdsOtherLabel(p: Element, label: Element): boolean {
  const m = labelMemo(label);
  const pi = m.chain.get(p);
  if (pi === undefined) return holdsOtherSlow(p, label);
  extendMemo(m, pi);
  // `p` (an ancestor of the label) holds label `l` exactly when it holds their nearest common
  // ancestor; entries are sorted nearest first, so stop at the first one above `p`.
  for (const e of m.entries) {
    if (e.ci > pi) break;
    if (e.blocks === undefined) e.blocks = box(e.c).h > 60 && splitsItems(e.c, label, e.l);
    if (e.blocks) return true;
  }
  return false;
}

interface Entry {
  l: Element;
  c: Element;
  ci: number;
  /** Does `l` count as another item's label (decided by the common ancestor alone)? */
  blocks?: boolean;
}

/**
 * Per label: its ancestor chain and the other known labels' common ancestors with it, found
 * level by level only as far up as a question needs. Scanning every known label for every
 * label was quadratic: 3,000 labels on a link farm cost seconds of script that starved frames
 * (r6 item 3). A level's subtree is walked when that is cheaper than the whole list.
 */
interface Memo {
  at: number;
  epoch: number;
  /** knownList entries up to here are accounted for at levels <= `level`. */
  seen: number;
  /** Levels whose other labels are all in `entries` (Infinity after a whole-list scan). */
  level: number;
  chain: Map<Element, number>;
  up: Element[];
  entries: Entry[];
  have: Set<Element>;
  sorted: boolean;
}
const memo = new Map<Element, Memo>();

function labelMemo(label: Element): Memo {
  const now = performance.now();
  let m = memo.get(label);
  if (!m || m.epoch !== knownEpoch || now - m.at >= 2000 || m.chain.get(label.parentElement as Element) !== 1) {
    const chain = new Map<Element, number>();
    const up: Element[] = [];
    let i = 0;
    for (let a: Element | null = label; a; a = a.parentElement) (chain.set(a, i++), up.push(a));
    if (memo.size > 800) memo.clear();
    m = { at: now, epoch: knownEpoch, seen: knownList.length, level: 0, chain, up, entries: [], have: new Set(), sorted: true };
    memo.set(label, m);
  }
  return m;
}

function addEntry(m: Memo, l: Element, c: Element, ci: number): void {
  if (m.have.has(l)) return;
  m.have.add(l);
  const last = m.entries[m.entries.length - 1];
  if (last && last.ci > ci) m.sorted = false;
  m.entries.push({ l, c, ci });
}

/** Make `m.entries` complete for every level up to `pi`. */
function extendMemo(m: Memo, pi: number): void {
  const label = m.up[0];
  // Labels noted since the memo was made: place each one directly (any level).
  if (m.seen < knownList.length) {
    for (let k = m.seen; k < knownList.length; k++) {
      const l = knownList[k];
      if (l === label || !l.isConnected || m.chain.has(l) || label.contains(l)) continue;
      let c: Element | null = l;
      while (c && !m.chain.has(c)) c = c.parentElement;
      if (c) addEntry(m, l, c, m.chain.get(c)!);
    }
    m.seen = knownList.length;
  }
  if (pi > m.level) {
    // Walk the new levels' subtrees (each minus the level below), unless that would visit more
    // nodes than a pass over the whole list costs.
    const budget = 64 + known.size * 8;
    let visited = 0;
    let lvl = m.level + 1;
    walk: for (; lvl <= pi; lvl++) {
      const c = m.up[lvl];
      const skip = m.up[lvl - 1];
      for (const k of c.children) {
        if (k === skip) continue;
        if (known.has(k)) addEntry(m, k, c, lvl);
        const all = k.getElementsByTagName('*');
        visited += all.length + 1;
        if (visited > budget) break walk;
        for (let j = 0; j < all.length; j++) if (known.has(all[j])) addEntry(m, all[j], c, lvl);
      }
    }
    if (lvl > pi) m.level = pi;
    else {
      for (const l of known) {
        if (l === label || !l.isConnected || m.chain.has(l) || label.contains(l)) continue;
        let c: Element | null = l;
        while (c && !m.chain.has(c)) c = c.parentElement;
        if (c) addEntry(m, l, c, m.chain.get(c)!);
      }
      m.level = Infinity;
    }
  }
  if (!m.sorted) {
    m.entries.sort((x, y) => x.ci - y.ci);
    m.sorted = true;
  }
}

function holdsOtherSlow(p: Element, label: Element): boolean {
  for (const l of known) {
    if (l === label || !l.isConnected || !p.contains(l) || l.contains(label) || label.contains(l)) continue;
    const c = common(l, label);
    if (c && c !== p && box(c).h <= 60) continue;
    if (c === p && box(p).h <= 60) continue;
    // Two labels of ONE item (a "By Sponsored" byline and a "Sponsored" badge in the same
    // story teaser): they part in blocks that are not look-alike items, so they are one label.
    if (c && !splitsItems(c, label, l)) continue;
    return true;
  }
  return false;
}

const hasContent = (el: Element) => el.matches('a[href], img') || has(el, 'a[href], img, picture, iframe, video, canvas, svg');

const hasHeading = (el: Element) => el.matches(HEAD) || has(el, HEAD);

/**
 * One of a run of look-alike siblings: two or more of the same tag, about the same size, with
 * their own link or picture, and built alike: the same class shape, or both titled by a heading
 * (results and story teasers). Rows inside one card (title, price, delivery) are not alike: only
 * one of them has the title.
 */
export function isRepeatedItem(el: Element, b: Box = box(el)): boolean {
  const p = el.parentElement;
  if (!p || b.w < 100 || b.h < 40 || !hasContent(el)) return false;
  const head = hasHeading(el);
  const key = shapeKey(el);
  let n = 0;
  let seen = 0;
  for (const s of p.children) {
    if (++seen > 80) break;
    if (s === el || s.tagName !== el.tagName) continue;
    const sb = box(s);
    if (sb.h < 20 || Math.abs(sb.w - b.w) > Math.max(24, b.w * 0.25)) continue;
    // About the same height too (rows inside one card differ: title, price, delivery), and
    // real content (a link or a picture), as cards and results have.
    if (Math.max(sb.h, b.h) > Math.min(sb.h, b.h) * 1.8 + 16 || !hasContent(s)) continue;
    if (hasHeading(s) !== head || (!head && shapeKey(s) !== key)) continue;
    if (++n >= 2) return true;
  }
  return false;
}

const area_ = (el: Element) => {
  const b = box(el);
  return b.w * b.h;
};

/**
 * A display-ad slot: at least 250×90 and 60,000 px² (300×250, 728×90, 300×600…), holding a
 * frame or almost no text of its own (a product card or story is text-heavy).
 */
function slotSized(el: Element): boolean {
  const b = box(el);
  if (b.w < 250 || b.h < 90 || b.w * b.h < 60000) return false;
  if (el.querySelector('iframe')) return true;
  return (el.textContent ?? '').replace(/\s+/g, ' ').trim().length <= 80;
}

/** Same-scheme link targets (host + path) inside `el`, at most 60. */
function linkKeys(el: Element): Set<string> {
  const out = new Set<string>();
  let n = 0;
  for (const a of el.matches('a[href]') ? [el] : el.querySelectorAll('a[href]')) {
    if (++n > 60) break;
    try {
      const u = new URL(a.getAttribute('href') ?? '', location.href);
      if (u.protocol === 'http:' || u.protocol === 'https:') out.add(u.hostname + u.pathname);
    } catch {
      /* unparsable */
    }
  }
  return out;
}

/**
 * The smallest block under `top` that still holds the label and everything that belongs with
 * it. Walking down the label's branch, a block whose siblings link to OTHER pages (story or
 * product cards beside a sponsored one) is where the label's own item starts; siblings that
 * link where the branch links (a product's picture and its title) belong to the same item.
 * Small siblings (a logo, a price row) never count. A label condemns only the smallest region
 * that holds it, and this does not depend on the cards being laid out alike yet.
 */
let narrowWhy = '';

/**
 * Round 9: is `s` the rest of the item whose title is in `kid`? A row with no heading of its own
 * that links where the title links (the price, the delivery line, the "see options" button) goes
 * with that title, whatever else it links to (a badge's help page). A neighbouring story has a
 * heading, or does not link to this title's page.
 */
function restOfItem(kid: Element, s: Element): boolean {
  if (hasHeading(s)) return false;
  const heads = kid.querySelectorAll(HEAD);
  if (heads.length !== 1) return false;
  const a = heads[0]!.closest('a[href]') ?? heads[0]!.querySelector('a[href]');
  if (!a) return false;
  const theirs = linkKeys(s);
  for (const k of linkKeys(a)) if (theirs.has(k)) return true;
  return false;
}

export function narrowToOwnItem(top: Element, label: Element): Element {
  narrowWhy = '';
  let unit = top;
  let node: Element = top;
  // Round 9: a card of a shop's list is one item, whatever its parts link to (shop.ts).
  if (shopCardAround(top) === top) return top;
  for (let i = 0; i < 24; i++) {
    let kid: Element | null = null;
    for (const c of node.children) if (c === label || c.contains(label)) kid = c;
    if (!kid || kid === label) break;
    const kb = box(kid);
    if (kb.w < 100 || kb.h < 40) break;
    let mine: Set<string> | null = null;
    for (const s of node.children) {
      if (s === kid || INERT.has(s.tagName)) continue;
      const sb = box(s);
      // Only items of the same row (look-alike blocks); a card's own picture, title and
      // "more choices" link are different blocks.
      if (sb.w < 100 || sb.h < 40 || !alikeItems(s, kid) || !sameItemShape(s, kid)) continue;
      // Items of a row sit side by side; items of a list stacked one above another are cards
      // of some height. A card's own stacked rows (title, rating, a badge linking to a help
      // page) are short: under 60 px, they are parts of one item.
      const sideBySide = Math.abs(sb.y - kb.y) < Math.min(sb.h, kb.h) * 0.5;
      if (!sideBySide && Math.min(sb.h, kb.h) < 60) continue;
      const theirs = linkKeys(s);
      if (!theirs.size) continue;
      if (restOfItem(kid, s)) continue;
      mine ??= linkKeys(kid);
      let other = '';
      for (const k of theirs) if (!mine.has(k)) other = k;
      if (other) {
        if (hasContent(kid)) {
          unit = kid;
          narrowWhy = `${tag(s)} ${Math.round(sb.w)}x${Math.round(sb.h)} links ${other.slice(0, 40)}`;
        }
        break;
      }
    }
    node = kid;
  }
  return unit;
}

/**
 * Does `unit` hold a list of other cards (3+ children, at least one a look-alike card-sized
 * item with a link or picture) that the label is not part of? Colour swatches, star ratings
 * and price rows inside a product card are not such a list.
 */
export function holdsOtherList(unit: Element, label: Element): boolean {
  let checked = 0;
  for (const e of unit.querySelectorAll('ul, ol, div, section')) {
    if (++checked > 300) return false;
    if (e.contains(label) || e.childElementCount < 3) continue;
    let linked = 0;
    let cardLike = false;
    for (const c of e.children) {
      if (!(c.matches('a[href]') || c.querySelector('a[href]'))) continue;
      linked++;
      if (!cardLike && isRepeatedItem(c)) cardLike = true;
    }
    if (linked >= 3 && cardLike && !sameTargets(unit, e)) return true;
  }
  return false;
}

/**
 * Do all of `list`'s links go where the rest of `unit` already links (the same pages or hosts)?
 * A sponsored result's sitelinks all run through the same click redirect as its title: they are
 * part of the ad, not a list of other content.
 */
function sameTargets(unit: Element, list: Element): boolean {
  const keys = (el: Element, skip: Element | null): Set<string> | null => {
    const out = new Set<string>();
    let n = 0;
    for (const a of el.querySelectorAll('a[href]')) {
      if (skip && skip.contains(a)) continue;
      if (++n > 60) break;
      try {
        const u = new URL(a.getAttribute('href') ?? '', location.href);
        if (u.protocol === 'http:' || u.protocol === 'https:') out.add(u.hostname + u.pathname);
      } catch {
        /* unparsable */
      }
    }
    return out.size ? out : null;
  };
  const inner = keys(list, null);
  const outer = keys(unit, list);
  if (!inner || !outer) return false;
  for (const k of inner) if (!outer.has(k)) return false;
  return true;
}

/** Is the label the unit's heading (in its top part)? */
function labelAtTop(unit: Element, label: Element): boolean {
  const u = box(unit);
  const l = box(label);
  return l.y - u.y <= Math.max(80, u.h * 0.25);
}

// A form counts only by its fields: an "Add to basket" button form is part of a product ad.
const OWN_MEDIA = 'iframe, img, picture, video';

/**
 * Does the label head the unit: near its top AND in its left half? A label at the top of a
 * sidebar beside a section's stories (Corriere's "PUBBLICITÀ" over a 300×600 slot) does not
 * head the section.
 */
export function labelHeads(unit: Element, label: Element): boolean {
  const u = box(unit);
  const l = box(label);
  // An invisible label (an aria-labelled 1×1 frame) heads nothing.
  if (l.w < 8 || l.h < 6) return false;
  if (!labelAtTop(unit, label) || l.x - u.x > Math.max(120, u.w * 0.5)) return false;
  // A caption inside a smaller block of its own (an "Advertisement" over a 300×250 slot at the
  // top-left of a story widget, a badge on the first tile of a grid) heads that block, not the
  // whole: the first block around it with its own frame or picture covers under half the unit.
  for (let p = label.parentElement; p && p !== unit && unit.contains(p); p = p.parentElement) {
    if (!p.querySelector(OWN_MEDIA)) continue;
    const b = box(p);
    return b.w * b.h >= 0.5 * u.w * u.h;
  }
  return true;
}


const PROTECTED =
  'iframe, video, audio, input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([readonly]):not([disabled]), textarea:not([readonly]), select';

/** Same-site pages (paths) and other-site hosts linked from `el`, skipping anything inside `skip`. */
function linkTargets(el: Element, skip: Element | null): { pages: Set<string>; hosts: Set<string>; n: number } {
  const pages = new Set<string>();
  const hosts = new Set<string>();
  let n = 0;
  const anchors = el.matches('a[href]') ? [el] : [...el.querySelectorAll('a[href]')];
  for (const a of anchors.slice(0, 60)) {
    if (skip && skip.contains(a)) continue;
    n++;
    try {
      const u = new URL(a.getAttribute('href') ?? '', location.href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      if (u.hostname === location.hostname) pages.add(u.pathname);
      else hosts.add(u.hostname);
    } catch {
      /* unparsable: counted only */
    }
  }
  return { pages, hosts, n };
}

/**
 * Climb from a lone labelled block while each parent only wraps it: it adds no other label, no
 * frame/player/form, no plain section heading (a heading with no link titles a section, not an
 * ad), little text, and no links to new pages of the site or new hosts beyond one. A sponsored
 * search result keeps its title and sitelinks (they all go to one place); a sidebar section
 * with "Most read" under its own heading stops the climb.
 */
const INERT = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'LINK', 'META']);

/** Is `cur` the first real child of `p` (a title block above the rest)? */
function firstReal(p: Element, cur: Element): boolean {
  for (const c of p.children) {
    if (INERT.has(c.tagName) || box(c).h < 2) continue;
    return c === cur;
  }
  return false;
}

let soloStop = '';

/**
 * Is `o` a media column that belongs with `cur`: a video or picture with almost no text of its
 * own, whose links (if any) go only where `cur` already links (a sponsored brand's clip beside
 * its product card, both pointing at the product)?
 */
function mediaPartner(o: Element, cur: Element): boolean {
  if (!o.querySelector('video, img, picture') && !o.matches('video, img, picture')) return false;
  if (o.querySelector('iframe, textarea, select, input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([readonly])')) return false;
  const text = o instanceof HTMLElement ? o.innerText : (o.textContent ?? '');
  if (text.replace(/\s+/g, ' ').trim().length > 60) return false;
  const theirs = linkKeys(o);
  if (!theirs.size) return true;
  const mine = linkKeys(cur);
  for (const k of theirs) if (!mine.has(k)) return false;
  return true;
}

/** Does `p` hold, outside `cur`, a link to a new destination that carries a title or a picture? */
function contentLinkBeside(p: Element, cur: Element, mine: { pages: Set<string>; hosts: Set<string> }): boolean {
  let n = 0;
  for (const a of p.querySelectorAll('a[href]')) {
    if (cur.contains(a)) continue;
    if (++n > 40) break;
    let u: URL;
    try {
      u = new URL(a.getAttribute('href') ?? '', location.href);
    } catch {
      continue;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
    if (u.hostname === location.hostname ? mine.pages.has(u.pathname) : mine.hosts.has(u.hostname)) continue;
    const text = (a.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text.length >= 20) return true;
    for (const img of a.querySelectorAll('img, picture, video')) if (box(img).w >= 60 && box(img).h >= 40) return true;
  }
  return false;
}

/**
 * Does `o` open with a short plain title line (not a link) and hold a block of content below
 * it (a player, pictures, a list) whose links don't go where `cur`'s go?
 */
function titledModule(o: Element, cur: Element): boolean {
  const ob = box(o);
  if (ob.h < 110) return false;
  let first: Element | null = null;
  for (const el of o.querySelectorAll('*')) {
    if (INERT.has(el.tagName) || el.children.length) continue;
    const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    first = el;
    break;
  }
  if (!first || first.closest('a[href], button')) return false;
  const fb = box(first);
  const title = (first.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (title.length < 3 || title.length > 60 || fb.h > 48 || fb.y - ob.y > 40) return false;
  // Something substantial below the title: at least 80 px of it.
  if (ob.y + ob.h - (fb.y + fb.h) < 80) return false;
  const mine = linkKeys(cur);
  if (!mine.size) return true;
  for (const k of linkKeys(o)) if (mine.has(k)) return false;
  return true;
}

function soloClimb(start: Element, label: Element): Element {
  soloStop = '';
  const v = viewport();
  const area = docArea();
  let cur = start;
  // Shops nest a card's parts deep (Amazon's video-and-product row is 12 levels above its label).
  for (let i = 0; i < 14; i++) {
    const p = cur.parentElement;
    if (!p || isStop(p) || holdsOtherLabel(p, label)) {
      soloStop = 'stop/label';
      break;
    }
    // A structural wrapper around a complete display placement adds
    // no evidence of ownership. Stop at the caption and its single
    // linked image so discovery and the descriptor use the same box.
    const link = cur.lastElementChild;
    if (p.childElementCount === 1 && cur.childElementCount === 2 && cur.firstElementChild === label &&
        link instanceof HTMLAnchorElement && /^https?:$/.test(link.protocol) && isOffsite(link.hostname) &&
        !cur.shadowRoot && !label.childElementCount && !label.shadowRoot &&
        /^advertisement$/i.test(label.textContent?.trim() ?? '') &&
        cur.textContent?.trim() === label.textContent?.trim() && bannerPicture(link)) {
      soloStop = 'self-contained display placement';
      break;
    }
    // A linked list entry carries its own destination. Short text-only
    // entries before or after it belong to the list, even when none is
    // large enough to count as a repeated card.
    if (cur.localName === 'li' && p.matches('ul,ol') && cur.querySelector('a[href]') &&
        p.querySelector(':scope > li:nth-of-type(2)')) {
      soloStop = 'linked list item';
      break;
    }
    const pb = box(p);
    if (pb.h > v.h * 0.9 || pb.w * pb.h > 0.25 * area) {
      soloStop = 'size';
      break;
    }
    // The label heads what follows: a title block ("Sponsored · See coffee machines") on top of a
    // strip of product tiles. The labelled unit is the whole group.
    const heads = firstReal(p, cur) && labelAtTop(p, label) && box(label).y - pb.y <= 80;
    let blocked = false;
    let text = 0;
    for (const o of p.children) {
      if (o === cur || INERT.has(o.tagName) || box(o).h < 2) continue;
      if (mediaPartner(o, cur)) continue;
      if (o.matches(PROTECTED) || o.querySelector(PROTECTED)) {
        blocked = true;
        soloStop = `protected in ${tag(o)}`;
      }
      // Running prose beside the labelled block is the page's content, not part of the ad.
      for (const para of o.matches('p') ? [o] : o.querySelectorAll('p')) {
        if (!blocked && (para.textContent ?? '').trim().length >= 60 && !para.closest('a[href]')) {
          blocked = true;
          soloStop = `prose in ${tag(o)}`;
        }
      }
      // Round 7: under a label that heads the group ("Customers frequently viewed · Sponsored"
      // over a carousel), the tiles' own titles (two or more narrow headings, a brand line on
      // each product tile) belong to the group; a section heading spans the block.
      const heads_ = [...(o.matches(HEAD) ? [o] : o.querySelectorAll(HEAD))].filter((h) => !(h.querySelector('a[href]') || h.closest('a[href]') || !(h.textContent ?? '').trim()));
      const ob = box(o);
      const tileTitles = heads && heads_.length >= 2 && heads_.every((h) => box(h).w < ob.w * 0.5);
      for (const h of tileTitles ? [] : heads_) {
        // The title right above the label ("Customers also viewed" / "Sponsored") is the
        // labelled block's own title, not a section heading.
        if (o === cur.previousElementSibling && box(label).y - (box(h).y + box(h).h) <= 60) continue;
        blocked = true;
        soloStop = `heading in ${tag(o)}`;
      }
      // Round 7: a module with a title line of its own on top (a plain-text "Videos from …"
      // over a player, "Watch next" over clips) is the site's section beside the slot, not part
      // of the ad — unless its links go where the labelled block's own links go.
      if (!blocked && titledModule(o, cur)) {
        blocked = true;
        soloStop = `titled module in ${tag(o)}`;
      }
      text += (o.textContent ?? '').replace(/\s+/g, ' ').trim().length;
      if (blocked) break;
    }
    if (blocked || text > (heads ? 6000 : 160)) {
      soloStop ||= `text ${text}${heads ? ' (heads)' : ''}`;
      break;
    }
    if (heads) {
      cur = p;
      continue;
    }
    const mine = linkTargets(cur, null);
    const added = linkTargets(p, cur);
    let newPages = 0;
    for (const x of added.pages) if (!mine.pages.has(x)) newPages++;
    let newHosts = 0;
    for (const x of added.hosts) if (!mine.hosts.has(x)) newHosts++;
    if (newPages + newHosts > 1 || added.n > 15) {
      soloStop = `links +${newPages}p +${newHosts}h n${added.n} at ${tag(p)}`;
      break;
    }
    // Round 6: a label belongs to the smallest self-contained paid item. Once the block has a
    // destination of its own, a neighbour that links somewhere else with a title or picture is
    // another item (the lead story above a one-line PR link, an unlabelled recipe card beside a
    // sponsored one), not chrome of this one.
    if (mine.n > 0 && newPages + newHosts > 0 && contentLinkBeside(p, cur, mine)) {
      soloStop = `item beside at ${tag(p)}`;
      break;
    }
    cur = p;
  }
  return cur;
}

/**
 * The unit a label belongs to, given the tight block around it (`tightUnit`, from discovery's
 * caption climb). Returns the first acceptable repeated ancestor; otherwise the tight block,
 * widened over wrappers that add nothing of their own (`soloClimb`).
 */
/** Debug: how the last unit of each label was chosen (shown by the labelled-recall tool). */
export const unitTrace = new WeakMap<Element, string>();
/**
 * The block each label belongs to, as discovery found it: its unit, or failing one its tight
 * block. A region that holds a label's block as a much smaller part of itself is a container
 * (F14), whatever else it holds: a row of the site's newsletter promos with one sponsored tile.
 */
export const labelBlock = new WeakMap<Element, Element>();

// Two paid search results can be scanned in separate passes. Once one
// collapses its measured size becomes zero. Keep the original geometry
// of an independently labelled result for comparison with its neighbour.
// This supplies a candidate boundary only. The neighbour needs its own
// disclosure, placement evidence and full policy checks.
const resultPeer = new WeakMap<Element, { list: Element; label: Element; size: Box }>();

function besideCollapsedResult(list: Element, item: Element, label: Element): boolean {
  if (item.tagName !== 'LI' || list.childElementCount !== 2 || !list.matches('ol,ul')) return false;
  const peer = item.previousElementSibling ?? item.nextElementSibling;
  if (!peer) return false;
  const prior = resultPeer.get(peer);
  if (!prior || prior.list !== list || !peer.contains(prior.label) ||
      peer.getAttribute('data-winnow') !== 'hide' || !peer.querySelector('h2 a[href],h3 a[href]') ||
      !item.querySelector('h2 a[href],h3 a[href]') || holdsOtherLabel(item, label)) return false;
  const b = box(item);
  return b.h >= 40 && b.w >= 100 && Math.abs(prior.size.w - b.w) <= b.w * 0.25 &&
    Math.max(b.h, prior.size.h) <= 1.8 * Math.min(b.h, prior.size.h) + 16;
}


/**
 * Is `cur` one of the items of a list of ads: two or more visible children of `p`, each holding
 * a disclosure label of its own (`cur` only this one) or built exactly like `cur` (same tag and
 * classes: an organic listing between paid ones), with at least one other labelled item?
 * `cur` must be at least 40 px tall and hold a link.
 */
function everySiblingLabelled(p: Element, cur: Element, label: Element): boolean {
  if (holdsOtherLabel(cur, label)) return false;
  const cb = box(cur);
  if (cb.h < 40 || !cur.querySelector('a[href]')) return false;
  const sig = (e: Element) => `${e.tagName}|${typeof e.className === 'string' ? e.className.trim() : ''}`;
  const mine = sig(cur);
  let n = 0;
  let labelled = 0;
  for (const c of p.children) {
    if (INERT.has(c.tagName) || box(c).h < 2) continue;
    n++;
    if (c === cur) continue;
    if (holdsOtherLabel(c, label)) labelled++;
    else if (sig(c) !== mine) return false;
  }
  return n >= 2 && labelled >= 1;
}

/**
 * Round 9: the slot around a label when the advert did not arrive: the largest box of advert size
 * that holds the label, at most the line "Article continues below this ad", and nothing else. With
 * no content to go by, no other step finds it, and it stayed as a blank space under its label.
 */
function bareSlotAround(label: Element): Element | null {
  const own = (label.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!own) return null;
  let out: Element | null = null;
  for (let p: Element | null = label, i = 0; p && i < 6 && !isStop(p); p = p.parentElement, i++) {
    const all = (p.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (all.length > own.length + 120) break;
    const at = all.indexOf(own);
    if (at < 0 || !onlyReadOn(`${all.slice(0, at)} ${all.slice(at + own.length)}`)) break;
    if (p.matches(`${OWN_MEDIA}, a[href], button`) || p.querySelector(`${OWN_MEDIA}, a[href], button, input, svg`)) break;
    const b = box(p);
    if (b.h > viewport().h * 1.2) break;
    if (b.w >= 200 && b.h >= 90) out = p;
  }
  return out;
}

export function unitOfLabel(label: Element, tight: Element | null): Element | null {
  const region = proposedUnit(label, tight);
  if (!region) return null;
  const part = picturePart(region, label);
  if (part !== region) {
    labelBlock.set(label, part);
    unitTrace.set(label, 'picture card with neighbouring site content');
  }
  return withPaidVideo(part, label);
}

function proposedUnit(label: Element, tight: Element | null): Element | null {
  // Round 9: a paid product's card in a shop's list is the unit, however deep the word sits
  // (a card's footer is a repeated item too, and was taken for the unit).
  const card = shopCardAround(label);
  if (card && card !== label && shopDisclosure(card, label, (label.textContent ?? '').trim())) {
    unitTrace.set(label, `product card ${tag(card)}`);
    labelBlock.set(label, card);
    return card;
  }
  const v = viewport();
  const area = docArea();
  // A "tight" block that already holds another label (a list item grouping three sponsored
  // results) is not this label's unit.
  const tightUnit = tight && !holdsOtherLabel(tight, label) ? tight : null;
  let cur: Element = label;
  let why = 'top';
  // Shops nest deep: Amazon's result item is 17 levels above its label, its video-and-product
  // result 25.
  for (let i = 0; i < 30; i++) {
    const p = cur.parentElement;
    if (!p || isStop(p)) break;
    const collapsedResult = besideCollapsedResult(p, cur, label);
    if (collapsedResult || holdsOtherLabel(p, label)) {
      why = `other label in ${tag(p)}`;
      // A list whose every item carries its own label (a search engine's block of three text
      // ads, each "Sponsored"): the label's item is the unit, whole.
      if (cur !== label && (collapsedResult || everySiblingLabelled(p, cur, label))) {
        const own = cur;
        if (!storySection(own, label) && !captionsBelow(own, label)) {
          if (!collapsedResult && own.tagName === 'LI' && p.childElementCount === 2 && p.matches('ul,ol')) {
            resultPeer.set(own, {list: p, label, size: box(own)});
          }
          unitTrace.set(label, `labelled item ${tag(own)} among labelled items of ${tag(p)}`);
          labelBlock.set(label, own);
          return own;
        }
      }
      break;
    }
    const pb = box(p);
    if (pb.h > v.h * 1.2 || pb.w * pb.h > 0.25 * area) {
      why = `too big ${tag(p)}`;
      break;
    }
    // An ad-slot-sized block captioned by the label ("PUBBLICITÀ" over a 300×600 slot) is the
    // unit; a much larger repeated block around it (a page section with the slot in its
    // sidebar) is the site's section, not the ad.
    if (tightUnit && tightUnit !== p && p.contains(tightUnit) && slotSized(tightUnit) && pb.w * pb.h > 2.5 * area_(tightUnit)) {
      why = `slot ${tag(tightUnit)} inside larger ${tag(p)}`;
      break;
    }
    cur = p;
    if (!isRepeatedItem(cur, pb)) continue;
    // A repeated item inside the tight block: the tight block came from discovery's caption
    // climb, which stops at an item of a page-level list and can be a whole row of story
    // columns (Spiegel's "Anzeige" teaser in one column of a row). The repeated item is the
    // finer unit, and the checks below still keep a section from being taken. Only a tight
    // block that is an ad slot (a frame or slot-sized box with its caption) stays the unit.
    if (tightUnit && !cur.contains(tightUnit) && (tightUnit.querySelector('iframe') || slotSized(tightUnit))) {
      why = `repeated ${tag(cur)} inside tight slot ${tag(tightUnit)}`;
      break;
    }
    if (cur === tightUnit || labelHeads(cur, label) || !holdsOtherList(cur, label)) {
      // A row whose labelled card is built differently from its neighbours (no heading, other
      // classes), or was laid out before its neighbours: the label's own card is the unit.
      const narrowed = narrowToOwnItem(cur, label);
      if (narrowed !== cur && splitCheckout(cur, narrowed)) {
        // Record the smaller boundary too. A second candidate discovered by
        // its picture must not inherit the label and hide the entire card.
        labelBlock.set(label, narrowed);
        unitTrace.set(label, 'ambiguous checkout beside a product title');
        return null;
      }
      const own = picturePart(narrowed, label);
      if (inLargerSection(own, label)) {
        why = `label's tile is a small part of ${tag(own)}`;
        break;
      }
      if (storySection(own, label)) {
        why = `repeated ${tag(own)} is a story section`;
        break;
      }
      if (captionsBelow(own, label)) {
        why = `label at the foot of ${tag(own)} captions what follows`;
        break;
      }
      unitTrace.set(label, own === cur ? `repeated ${tag(cur)}` : `own item ${tag(own)} in repeated ${tag(cur)} (beside ${narrowWhy})`);
      labelBlock.set(label, own);
      return own;
    }
    why = `repeated ${tag(cur)} holds other list`;
    break;
  }
  const start = tightUnit ?? (tight ? label.parentElement : null);
  let out = start ? soloClimb(start, label) : tight ? null : bareSlotAround(label);
  // A headline list or story grid with one paid row: no unit we can hide whole without the
  // site's stories (the row itself is below the size we hide).
  if (out && storySection(out, label)) {
    soloStop += `; ${tag(out)} is a story section`;
    out = null;
  } else if (out && inLargerSection(out, label)) {
    soloStop += `; label's tile is a small part of ${tag(out)}`;
    out = null;
  } else if (out && captionsBelow(out, label)) {
    soloStop += `; label at the foot of ${tag(out)}`;
    out = null;
  }
  unitTrace.set(label, `${why}; solo from ${tightUnit ? tag(tightUnit) : '-'} to ${out ? tag(out) : '-'} (${soloStop})`);
  const block = out ?? tightUnit;
  if (block) labelBlock.set(label, block);
  return out;
}

/** Does region `el` hold the block its label belongs to as a much smaller part of itself? */
export function holdsLabelBlock(el: Element, label: Element): boolean {
  const lb = labelBlock.get(label);
  if (!lb || lb === el || !el.contains(lb)) return false;
  // A long, wrapping product title can occupy most of a narrow card.
  // It still cannot settle ownership of the controls beside the price.
  if (splitCheckout(el, lb)) return true;
  // The block must be an item of its own (a frame, a picture or a link), not just a caption
  // line, and the region must hold more than it: other media or text outside the block.
  if (!lb.matches(`${OWN_MEDIA}, a[href]`) && !lb.querySelector(`${OWN_MEDIA}, a[href]`)) return false;
  const a = box(lb);
  const b = box(el);
  if (a.w * a.h >= 0.6 * b.w * b.h) return false;
  for (const m of el.querySelectorAll(`${OWN_MEDIA}, a[href]`)) if (!lb.contains(m) && shownBox(m)) return true;
  let outside = 0;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n && outside <= 40; n = walker.nextNode()) if (!lb.contains(n)) outside += (n.textContent ?? '').trim().length;
  return outside > 40;
}

const shownBox = (e: Element) => {
  const r = box(e);
  return r.w >= 8 && r.h >= 8;
};

/** Real media: a frame, a video, or a picture at least 60 px each way (not an icon). */
function realMedia(el: Element): Element[] {
  const out: Element[] = [];
  for (const m of el.querySelectorAll('iframe, video, img, picture')) {
    if (out.length >= 12) break;
    const b = box(m);
    if (m.matches('iframe, video') ? b.w * b.h >= 2500 : b.w >= 60 && b.h >= 60) out.push(m);
  }
  return out;
}

/**
 * Is the label's own media block (the first block around it with a frame or a real picture) a
 * small part of `cand`, beside other real media of `cand`? Then `cand` is a section holding the
 * labelled tile (a podcast shelf with one ad tile), and the tile is the label's unit.
 */
export function inLargerSection(cand: Element, label: Element): boolean {
  for (let p = label.parentElement; p && p !== cand && cand.contains(p); p = p.parentElement) {
    const mine = realMedia(p);
    if (!mine.length) continue;
    const a = box(p);
    const b = box(cand);
    if (a.w * a.h >= 0.4 * b.w * b.h) return false;
    return realMedia(cand).some((m) => !p!.contains(m));
  }
  return false;
}

/**
 * Is region `el` a container around a labelled item: the label sits in one of several
 * look-alike items inside it, or another label shares it? Then the label condemns only that
 * item, never the container (a row of two newsletter cards and one sponsored card).
 */
export function holdsLabelledItem(el: Element, label: Element): boolean {
  if (!el.contains(label) || el === label) return false;
  if (holdsOtherLabel(el, label)) return true;
  for (let p = label.parentElement; p && p !== el; p = p.parentElement) if (isRepeatedItem(p)) return true;
  return false;
}

/**
 * Distinct story targets in a block: links titled by a heading or a headline-length text.
 * `own` counts the site's own; `all` also counts stories on sister sites (a portal's grid
 * mixes its own stories with a partner site's), which matter only beside some of its own.
 */
export function siteStories(el: Element): { own: number; all: number } {
  const own = new Set<string>();
  const all = new Set<string>();
  // Round 7: each shown headline counts once. A shop card's two "+8 other colours/patterns"
  // links go to different variants of one product; a section's stories have different titles.
  const texts = new Set<string>();
  let n = 0;
  for (const a of el.querySelectorAll('a[href]')) {
    if (++n > 120 || own.size >= 6) break;
    const text = (a.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text.length < 25 && !a.closest(HEAD) && !a.querySelector(HEAD)) continue;
    if (text && texts.has(text.toLowerCase())) continue;
    // …and only stories that are shown (not a closed popover's "Learn more" links).
    if (a.getClientRects().length === 0) continue;
    if (text) texts.add(text.toLowerCase());
    // Resolved against the page, so relative links (most sites' own stories) count.
    let u: URL;
    try {
      u = new URL(a.getAttribute('href') ?? '', location.href);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || !u.hostname) continue;
    const key = u.hostname + u.pathname;
    if (key === location.hostname + location.pathname) continue;
    all.add(key);
    if (!isOffsite(u.hostname)) own.add(key);
  }
  return { own: own.size, all: all.size };
}

/**
 * A block with three or more of the site's own stories (or four or more stories, some of
 * them the site's own) is the site's section, not one paid unit, unless the label heads it
 * (a "Sponsored" carousel header, a "Partner content" strip). A grid of other sites' stories
 * only, as in a recommendation widget, is not a section.
 */
export function storySection(el: Element, label: Element): boolean {
  const s = siteStories(el);
  return (s.own >= 3 || (s.all >= 4 && s.own >= 1)) && !labelHeads(el, label);
}

/**
 * Does the label caption something BELOW content rather than the block? An "Advertisement"
 * at the foot of a long write-up or a reader's comment heads the ad slot that follows the
 * content (a gallery of game reviews with a slot after each); the block is the site's. A
 * label in the lower half of a block, after 150+ characters of the block's text, never owns
 * it. Paid cards carry their label at the top, or above their title and price.
 */
export function captionsBelow(el: Element, label: Element): boolean {
  const b = box(el);
  const lb = box(label);
  if (lb.y < b.y + b.h * 0.5) return false;
  // A disclosure that closes the block (nothing under it) and reads as the block's own: set
  // to the right ("Sponsored ⓘ" under a shop's sponsored-brand unit), or an adjective that
  // describes what it is attached to ("Sponsored", "Gesponsert"). A caption over a slot that
  // follows is a noun ("Advertisement") with the slot below it.
  if (b.y + b.h - (lb.y + lb.h) <= 24 && (lb.x + lb.w / 2 > b.x + b.w * 0.6 || ADJECTIVE.test((label.textContent ?? '').trim()))) return false;
  // Round 7: an adjective ("Sponsored") lower in a card, with no slot under it (only the card's
  // own button row or price): a shop's product card that prints its tag after the title and
  // specifications. A caption over a slot has the slot (a frame, a large picture) below it.
  if (ADJECTIVE.test((label.textContent ?? '').trim()) && !slotBelow(el, label)) return false;
  // Only the text BEFORE the label counts: a product card's title and price follow its label.
  return visibleTextBefore(el, label, 150) > 150;
}

/** A frame, ad element or large picture in `el` after `label`: the thing a caption would head. */
function slotBelow(el: Element, label: Element): boolean {
  for (const m of el.querySelectorAll('iframe, ins, img, picture, video')) {
    if (!(label.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING) || label.contains(m)) continue;
    const mb = box(m);
    if (m.matches('iframe, ins') || mb.w * mb.h >= 20000) return true;
  }
  return false;
}

const ADJECTIVE = /^(sponsored|promoted|gesponsert|gesponsord|sponsoris|patrocinad|sponsorizzat|sponsorowan|sponsrat|sponsrad)/i;

const NO_TEXT = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'OPTION']);

/**
 * Characters of text a reader can see in `el` before `label` (counting stops past `max`).
 * Script and style text and hidden blocks don't count: a slot's inline config script is not a
 * write-up above its "Sponsored" caption.
 */
export function visibleTextBefore(el: Element, label: Element, max: number): number {
  let n = 0;
  const hiddenCache = new Map<Element, boolean>();
  const hidden = (e: Element): boolean => {
    let v = hiddenCache.get(e);
    if (v === undefined) {
      v = NO_TEXT.has(e.tagName) || (typeof e.checkVisibility === 'function' && !e.checkVisibility({ visibilityProperty: true }));
      hiddenCache.set(e, v);
    }
    return v;
  };
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (label.contains(t) || label.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING) break;
    const p = t.parentElement;
    if (!p || hidden(p)) continue;
    n += (t.nodeValue ?? '').replace(/\s+/g, ' ').trim().length;
    if (n > max) break;
  }
  return n;
}

/**
 * Does region `el` own the label `label` inside it? True when `el` is the label's unit: no
 * repeated item lies between the label and `el` (else `el` is a container of several items),
 * no other label shares `el`, and `el` is not a fragment of a larger repeated unit above it.
 */
export function ownsLabel(el: Element, label: Element): boolean {
  if (!el.contains(label) || el === label) return false;
  // A label the reader cannot see (an aria-label on a 1×1 tracking frame) owns no block around it.
  const lb = box(label);
  if (lb.w < 4 || lb.h < 4) return false;
  if (holdsOtherLabel(el, label)) return false;
  // Both halves belong to one product when the separate link is explicitly a
  // sponsored clip naming the same product. The two columns can look like peers.
  const card = pairedProduct(el, label);
  if (card && !storySection(card, label) && !inLargerSection(card, label) && !captionsBelow(card, label)) return true;
  if (storySection(el, label) || captionsBelow(el, label) || inLargerSection(el, label)) return false;
  for (let p = label.parentElement; p && p !== el; p = p.parentElement) {
    if (isRepeatedItem(p)) {
      // A repeated item strictly inside the region: the region holds several items.
      return false;
    }
  }
  return unitOfLabel(label, el) === el;
}
