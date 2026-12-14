/**
 * Candidate discovery: find removable regions using generic structure only.
 *
 * Pass 1 walks the subtree in short (~6 ms) slices and collects *seeds*:
 *   iframes/embeds · fixed/sticky boxes · disclosure labels · ad-shaped boxes ·
 *   off-site links · repeated sibling groups (feed/list cards).
 * Pass 2 turns each seed into a *region* (code picks the element, never the model):
 *   tight wrappers for frames/banners, the enclosing card or block for labels,
 *   the off-site link cluster for link blocks.
 * Pass 3 removes protected regions and deduplicates nested boxes.
 */
import type { CandidateKind } from '../shared/types.ts';
import { composedParent, composedUnit } from './composed.ts';
import {
  box,
  classifyLabel,
  langOf,
  inNavigation,
  isAdShaped,
  isControlText,
  isOffsite,
  isStop,
  labelText,
  shown,
  matchDisclosureSentence,
  isOwnUi,
  ownText,
  protectedReason,
  shapeKey,
  hostOfUrl,
  viewport,
  docSize,
  hasAdName,
  headingLabel,
  yieldToMain,
  type Box,
} from './dom.ts';
import { noteLabel, unitOfLabel, unitTrace } from './units.ts';
import { adjacentCaption, advertPart, isSlot, siteBeside, slotFrame } from './furniture.ts';
import { checkoutStrip } from './shop.ts';
import { actionCard, fitUnit, labelPlacement, labelVeto } from './placement.ts';

export interface Found {
  el: Element;
  /**
   * The element that was found, when `el` is the shadow host it fills: a region that is the
   * whole of a component's shadow root (a card, an ad slot with its caption) is hidden at the
   * host, in the page's own DOM, and described from what is inside.
   */
  content?: Element;
  kind: CandidateKind;
  fixed: boolean;
  /** Label element or attribute text, when the region carries a disclosure label. */
  label?: { text: string; el: Element | null };
  /** For list cards: the list container. */
  list?: Element;
  /** The region was resolved as the unit its disclosure label belongs to (units.ts). */
  labelUnit?: boolean;
  /** The unit is drawn by several components, its label in one of them (composed.ts). */
  composed?: boolean;
  /** Debug: how that unit was chosen. */
  unitTrace?: string;
}

export interface DiscoverOptions {
  /** Max milliseconds of continuous work before yielding. */
  sliceMs: number;
  /** Skip elements already tracked as regions (and stop early if cancelled). */
  isKnown: (el: Element) => boolean;
  cancelled: () => boolean;
  /** Debug mode only: notes why a seed or region was dropped (shown as `data-winnow-why`). */
  trace?: (el: Element, why: string) => void;
  /**
   * A first look: only walk elements that reach into this band of the viewport (px, viewport
   * coordinates). Subtrees wholly above or below it are skipped, so the first hide on a huge
   * page does not wait for the whole document. The full pass follows.
   */
  band?: { top: number; bottom: number };
  /** Of the root's own children, walk only these: a unit is seen as its column's item, without
   * paying for the rest of the column (the early pass). */
  only?: Set<Element>;
  /** Open shadow roots met on the walk, and components that have not drawn anything yet: the
   * page's observer does not see into either (index.ts watches them). */
  onShadow?: (root: ShadowRoot) => void;
  onEmptyComponent?: (el: Element) => void;
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'svg', 'SVG', 'PATH', 'BR', 'WBR', 'SOURCE', 'TRACK', 'OPTION', 'CANVAS', 'VIDEO', 'AUDIO', 'MATH', 'PICTURE', 'SELECT', 'TEXTAREA']);
const NON_CARD_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SPAN', 'BR', 'TR', 'TD', 'TH', 'OPTION', 'DT', 'DD', 'LABEL', 'BUTTON', 'B', 'I', 'EM', 'STRONG', 'SMALL', 'IMG', 'INPUT', 'TIME', 'CODE', 'PRE', 'BLOCKQUOTE', 'FIGCAPTION']);
const KIND_RANK: Record<CandidateKind, number> = { labelled: 7, 'odd-card': 6, iframe: 5, overlay: 4, offsite: 3, 'link-block': 3, banner: 2, card: 1, picked: 0 };
const MAX_LIST_MEMBERS = 120;
/** Shadow roots waiting to be walked in one scan (a portal's front page has several hundred). */
const MAX_SHADOW_ROOTS = 3000;
/** Empty leaf elements whose ::before/::after content is checked for a label, per scan. */
const MAX_PSEUDO_CHECKS = 1500;
// Very long feeds may exhaust the general allowance on card containers.
// Reserve a small number of reads for badge styles already seen in this scan.
const MAX_REPEAT_BADGES = 128;
/** Elements that never draw ::before/::after content (replaced or void), so need no style read. */
const NO_PSEUDO = new Set(['IMG', 'BR', 'HR', 'INPUT', 'SOURCE', 'VIDEO', 'AUDIO', 'IFRAME', 'CANVAS', 'TEXTAREA', 'SELECT', 'OBJECT', 'EMBED', 'PICTURE', 'META', 'LINK', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'path', 'use', 'rect', 'circle', 'svg']);
const MAX_OFFSITE_SEEDS = 80;

interface Seeds {
  frames: Element[];
  fixed: Element[];
  labels: { el: Element; text: string; attr: boolean; slot?: boolean }[];
  banners: Element[];
  offsite: Element[];
  lists: Map<Element, { members: Element[]; odd: Element[] }>;
}

const textLen = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').length;

export async function discover(root: Element, opts: DiscoverOptions): Promise<Found[]> {
  const seeds = await collectSeeds(root, opts);
  if (opts.cancelled()) return [];
  const regions = await resolveSeeds(seeds, opts);
  if (opts.cancelled()) return [];
  return dedupe(regions, opts);
}

// ------------------------------------------------------------------ pass 1

async function collectSeeds(root: Element, opts: DiscoverOptions): Promise<Seeds> {
  const seeds: Seeds = { frames: [], fixed: [], labels: [], banners: [], offsite: [], lists: new Map() };
  const filter = {
    acceptNode(node: Node) {
      const el = node as Element;
      if (SKIP_TAGS.has(el.tagName) || isOwnUi(el)) return NodeFilter.FILTER_REJECT;
      if (opts.only && el.parentNode === root && !opts.only.has(el)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  };
  // Open shadow roots are walked too (web-component sites put whole feeds in them).
  const roots: (Element | ShadowRoot)[] = [root];
  let sliceStart = performance.now();
  let n = 0;
  let offsiteCount = 0;
  let pseudoChecks = 0;
  const badgeStyles = new Set<string>();
  while (roots.length) {
    const r = roots.shift()!;
    const walker = document.createTreeWalker(r, NodeFilter.SHOW_ELEMENT, filter);
    let node: Node | null = r instanceof ShadowRoot ? walker.nextNode() : r;
    while (node) {
      const el = node as Element;
      if ((++n & 31) === 0 && performance.now() - sliceStart > opts.sliceMs) {
        await yieldToMain();
        if (opts.cancelled()) return seeds;
        sliceStart = performance.now();
      }
      const cs = getComputedStyle(el);
      if (cs.display === 'none') {
        node = skipSubtree(walker, el);
        continue;
      }
      if (opts.band && el !== root && cs.position !== 'fixed' && cs.position !== 'sticky') {
        const b = el.getBoundingClientRect();
        if (b.height > 0 && (b.bottom < opts.band.top || b.top > opts.band.bottom)) {
          node = skipSubtree(walker, el);
          continue;
        }
      }
      const sr = (el as HTMLElement).shadowRoot;
      if (sr) {
        opts.onShadow?.(sr);
        if (roots.length < MAX_SHADOW_ROOTS) roots.push(sr);
      } else if (opts.onEmptyComponent && el.localName.includes('-') && (!el.childElementCount || !el.matches(':defined'))) opts.onEmptyComponent(el);
      const tag = el.tagName;
      if (tag === 'IFRAME' || tag === 'EMBED' || tag === 'OBJECT') {
        seeds.frames.push(el);
        node = skipSubtree(walker, el);
        continue;
      }
      const pos = cs.position;
      if ((pos === 'fixed' || pos === 'sticky') && el !== root) {
        const b = box(el);
        if (b.w >= 160 && b.h >= (b.w >= 300 ? 30 : 40) && b.w * b.h >= 12000) seeds.fixed.push(el);
      }
      // Disclosure labels: short isolated text (never link/button text, never in navigation),
      // or an aria-label/title/alt.
      const lt = labelText(el);
      if (lt !== null) {
        const m = lt.trim() ? headingLabel(el, classifyLabel(lt, langOf(el))) : null;
        if (m && !inNavigation(el) && !isControlText(el, m.text, m.strength === 'strong') && shown(el)) {
          seeds.labels.push({ el, text: m.text, attr: false });
          noteLabel(el);
        } else if (m && m.strength === 'strong') opts.trace?.(el, `label "${m.text}" skipped: ${inNavigation(el) ? 'navigation' : !shown(el) ? 'not shown' : 'control text'}`);
      } else if (el.childElementCount <= 1) {
        const own = ownText(el);
        if (own.length > 60 && own.length <= 220) {
          const lbl = matchDisclosureSentence(own);
          if (lbl && !inNavigation(el) && shown(el)) seeds.labels.push({ el, text: lbl, attr: false });
        }
      }
      // A label drawn by CSS (`.pk::before { content: "Promoted" }`) on an empty element, or
      // (round 7) on an ad slot itself: a slot-sized box with a few children whose ::before says
      // "ADVERTISEMENT" above the creative it holds.
      const emptyEl = el.childElementCount === 0 && !(el.textContent ?? '').trim();
      const general = pseudoChecks < MAX_PSEUDO_CHECKS;
      const slotEl = general && !emptyEl && el.childElementCount <= 3 && (tag === 'DIV' || tag === 'SECTION' || tag === 'ASIDE') && slotBox(el);
      // A repeated class only justifies another style read. CSS may vary
      // with the item's attributes, language or position in the list.
      const repeat = !general && emptyEl && badgeStyles.size > 0 &&
        pseudoChecks < MAX_PSEUDO_CHECKS + MAX_REPEAT_BADGES &&
        badgeStyles.has(el.getAttribute('class') ?? '');
      if (((general && emptyEl) || slotEl || repeat) && !NO_PSEUDO.has(tag)) {
        pseudoChecks++;
        const p = pseudoLabel(el);
        if (p) {
          const m = classifyLabel(p);
          if (m && m.strength === 'strong' && slotEl && !inNavigation(el) && shown(el)) {
            seeds.labels.push({ el, text: m.text, attr: false, slot: true });
            noteLabel(el);
          } else if (m && emptyEl && !inNavigation(el) && !isControlText(el, m.text, m.strength === 'strong') && shown(el)) {
            const style = el.getAttribute('class');
            if (m.strength === 'strong' && style && style.length <= 128) badgeStyles.add(style);
            seeds.labels.push({ el, text: m.text, attr: false, slot: slotBox(el) });
            noteLabel(el);
          }
        }
      }
      for (const attr of ['aria-label', 'title', 'alt'] as const) {
        const v = el.getAttribute(attr);
        if (v && v.length <= 48) {
          const m = classifyLabel(v);
          if (m && !inNavigation(el) && shown(el)) {
            // Not noted as a unit boundary: an image's alt ("Sponsored Ad – <title>") repeats the
            // card's own visible label.
            seeds.labels.push({ el, text: m.text, attr: true });
            break;
          }
        }
      }
      if (tag === 'A' && offsiteCount < MAX_OFFSITE_SEEDS) {
        const host = hostOfUrl(el.getAttribute('href'));
        if (isOffsite(host) && !el.closest('footer, nav, [role=contentinfo], [role=navigation]')) {
          if (el.querySelector('img, picture') || textLen(el) >= 12) {
            seeds.offsite.push(el);
            offsiteCount++;
          }
        }
      } else if (tag === 'DIV' || tag === 'INS' || tag === 'ASIDE' || tag === 'SECTION' || tag === 'IMG' || tag === 'A' || tag === 'FIGURE') {
        if (el.childElementCount <= 4 && isAdShaped(box(el))) seeds.banners.push(el);
      }
      if (el.childElementCount >= 3) noteList(el, seeds);
      node = walker.nextNode();
    }
  }
  return seeds;
}

/** An ad-slot-sized box: 250×90 or more, 60,000 px² or more, no taller than a screen. */
function slotBox(el: Element): boolean {
  const b = box(el);
  return b.w >= 250 && b.h >= 90 && b.w * b.h >= 60000 && b.h <= viewport().h;
}

/** The text of an element's ::before/::after `content`, if short. */
function pseudoLabel(el: Element): string | null {
  let out = '';
  for (const which of ['::before', '::after']) {
    const c = getComputedStyle(el, which).content;
    if (!c || c === 'none' || c === 'normal') continue;
    for (const m of c.matchAll(/"((?:[^"\\]|\\.)*)"/g)) out += m[1];
  }
  out = out.trim();
  return out && out.length <= 48 ? out : null;
}

function skipSubtree(walker: TreeWalker, el: Element): Node | null {
  walker.currentNode = el;
  let next = walker.nextSibling();
  let cur: Node | null = el;
  while (!next && cur) {
    cur = walker.parentNode();
    if (!cur) return null;
    next = walker.nextSibling();
  }
  return next;
}

function noteList(el: Element, seeds: Seeds): void {
  const groups = new Map<string, Element[]>();
  let total = 0;
  for (const c of el.children) {
    if (SKIP_TAGS.has(c.tagName)) continue;
    total++;
    const k = shapeKey(c);
    const g = groups.get(k);
    if (g) g.push(c);
    else groups.set(k, [c]);
  }
  let best: Element[] = [];
  for (const g of groups.values()) if (g.length > best.length) best = g;
  if (best.length < 3 || best.length < total * 0.4) return;
  if (NON_CARD_TAGS.has(best[0]!.tagName)) return;
  const inBest = new Set(best);
  const odd: Element[] = [];
  for (const c of el.children) if (!SKIP_TAGS.has(c.tagName) && !inBest.has(c) && odd.length < 10) odd.push(c);
  seeds.lists.set(el, { members: best.slice(0, MAX_LIST_MEMBERS), odd: odd.slice(0, 10) });
}

// ------------------------------------------------------------------ pass 2

function tight(child: Box, parent: Box, extraText: number, parentKids: number): boolean {
  return parent.w <= child.w * 1.15 + 24 && parent.h <= child.h * 1.35 + 48 && extraText <= 60 && parentKids <= 6;
}

/** Climb while the parent is just a wrapper around `el` (plus maybe a short label). */
function tightWrapper(el: Element, lists: Seeds['lists']): Element {
  const slot = el.matches('iframe') || isSlot(el);
  let cur = el;
  let curBox = box(cur);
  let curText = textLen(cur);
  for (let i = 0; i < 6; i++) {
    const p = cur.parentElement;
    if (!p || isStop(p) || lists.has(p)) break;
    const pb = box(p);
    const pt = textLen(p);
    // A wide slot whose only content is this element (plus maybe a short label) is still its wrapper.
    const soleContent = p.childElementCount <= 2 && pt - curText <= 40 && pb.h <= curBox.h * 1.35 + 48 && pb.w <= viewport().w;
    if (!tight(curBox, pb, pt - curText, p.childElementCount) && !soleContent) break;
    // Round 10: the box takes only the advert and its own furniture, nothing of the site's.
    // Only from a slot: a product card's picture may have an advert's shape, and its card is its unit.
    if (slot && siteBeside(p, [cur])) break;
    // Don't lose the slot's own identity in a stack of empty ancestors.
    // Plain wrappers can collapse once the slot is hidden. A sticky or
    // positioned slot needs the boundary that actually positions it.
    if (el.matches('iframe') && cur !== el && hasAdName(cur) && pt === curText && !hasAdName(p) && getComputedStyle(p).position === 'static') break;
    cur = p;
    curBox = pb;
    curText = pt;
  }
  return cur;
}

function substantial(el: Element, b: Box, labelLen: number): boolean {
  // Wide thin bars (a 1280×38 sticky sponsor strip, a 320×50 banner) count; small chips don't.
  if (b.w < 100 || b.h < (b.w >= 300 ? 30 : 40) || b.w * b.h < 12000) return false;
  if (el.matches('iframe, img, a[href]') || el.querySelector('img, picture, iframe, video, canvas, svg, a[href], embed, object')) return true;
  return textLen(el) - labelLen >= 50;
}

/** Is `cur` the first visible child of `p` (a title row above the rest)? */
function firstReal(p: Element, cur: Element): boolean {
  for (const c of p.children) {
    if (SKIP_TAGS.has(c.tagName) || box(c).h < 2) continue;
    return c === cur;
  }
  return false;
}

/** From a disclosure label up to the block it describes. */
/** Does `p` hold, beside `cur`, a block of content of its own? */
function siblingContent(p: Element, cur: Element, labelLen: number): boolean {
  for (const c of p.children) {
    if (c === cur || SKIP_TAGS.has(c.tagName)) continue;
    if (substantial(c, box(c), labelLen)) return true;
  }
  return false;
}

function labelRegion(start: Element, labelLen: number, lists: Seeds['lists']): Element | null {
  let cur: Element = start;
  let curBox = box(cur);
  for (let i = 0; i < 12; i++) {
    const isSub = substantial(cur, curBox, labelLen);
    const p = cur.parentElement;
    if (!p || isStop(p)) return isSub ? cur : null;
    if (lists.has(p)) {
      if (isSub) return cur; // cur is a card of a list
      // The label's title row heads a list of tiles (a search engine's "Shop …  Ads" carousel):
      // the list is the labelled unit, if it is no bigger than a carousel. The unit checks
      // (story sections, other labels) still apply.
      const pb = box(p);
      if (firstReal(p, cur) && box(cur).h <= 60 && pb.h <= viewport().h * 0.9 && pb.w * pb.h <= 0.15 * docArea()) return p;
      return null;
    }
    const pb = box(p);
    const v = viewport();
    if (isSub) {
      const extraText = textLen(p) - textLen(cur);
      // The parent adds only a picture or an icon beside this block (a card's image column):
      // it is still the same unit.
      const mediaBeside = extraText <= 40 && p.childElementCount <= 4 && pb.h <= curBox.h * 1.5 + 48 && pb.w <= v.w * 0.9;
      if (!tight(curBox, pb, extraText, p.childElementCount) && !mediaBeside) return enclosingCard(cur, lists) ?? cur;
    } else if (pb.h > v.h * 1.3 || pb.w * pb.h > 0.3 * docArea()) {
      return null; // label floats inside a big container: no sensible region
    } else if (curBox.w >= 250 && curBox.h >= 90 && curBox.w * curBox.h >= 60000 && textLen(cur) <= labelLen + 20 && siblingContent(p, cur, labelLen)) {
      // Round 7: an ad-slot-sized box holding nothing but its caption (a slot still loading, or
      // unfilled) is the unit; the content beside it (the site's video module under the slot)
      // is not part of the ad.
      return cur;
    }
    cur = p;
    curBox = pb;
  }
  return substantial(cur, curBox, labelLen) ? cur : null;
}

const RAIL_TITLE = /^(?:(?:from )?around the web|from the web|from our partners|offers from our partners|(?:partner|sponsored|promoted) (?:links|offers|stories|content)|recommended by\b.*|paid links)$/i;

/**
 * The block a link-rail title stands over: the title (or a one-child wrapper around it, at most
 * 40 px tall) is followed by a sibling holding three or more links, at least 80% to other
 * sites, no taller than a screen. The site's own "Related" rows link to the site and never
 * qualify.
 */
function railBelow(label: Element, text: string): Element | null {
  if (!RAIL_TITLE.test(text.trim())) return null;
  let t: Element = label;
  for (let i = 0; i < 2 && t.parentElement && t.parentElement.childElementCount === 1 && box(t.parentElement).h <= 40; i++) t = t.parentElement;
  if (box(t).h > 40) return null;
  const next = t.nextElementSibling;
  if (!next || isStop(next)) return null;
  const nb = box(next);
  if (nb.h < 40 || nb.h > viewport().h || !substantial(next, nb, 0)) return null;
  const links = [...next.querySelectorAll('a[href]')].slice(0, 40);
  if (links.length < 3) return null;
  let off = 0;
  for (const a of links) if (isOffsite(hostOfUrl(a.getAttribute('href')))) off++;
  return off / links.length >= 0.8 ? next : null;
}

/** If `el` sits inside one item of a repeated list (a feed card), that item is the region. */
function enclosingCard(el: Element, lists: Seeds['lists']): Element | null {
  let cur: Element | null = el;
  for (let i = 0; i < 8 && cur; i++) {
    const p: Element | null = cur.parentElement;
    if (!p || isStop(p)) return null;
    if (lists.has(p)) return isCard(cur, box(cur)) ? cur : null;
    cur = p;
  }
  return null;
}

function docArea(): number {
  const d = docSize();
  return d.w * d.h;
}

/** From an off-site link to the cluster of off-site links around it. */
function offsiteRegion(a: Element, lists: Seeds['lists']): Element | null {
  let cur: Element = a;
  for (let i = 0; i < 8; i++) {
    const p = cur.parentElement;
    if (!p || isStop(p) || lists.has(p)) break;
    const links = p.querySelectorAll('a[href]');
    if (links.length > 40) break;
    let off = 0;
    for (const l of links) if (isOffsite(hostOfUrl(l.getAttribute('href')))) off++;
    if (off / Math.max(1, links.length) < 0.6) break;
    const pb = box(p);
    if (pb.h > viewport().h * 1.2 || pb.w * pb.h > 0.3 * docArea()) break;
    cur = p;
  }
  // A lone link inside running text is not a region.
  const b = box(cur);
  return substantial(cur, b, 0) ? cur : null;
}

function isCard(el: Element, b: Box): boolean {
  if (NON_CARD_TAGS.has(el.tagName)) return false;
  const v = viewport();
  if (b.w < 120 || b.h < 48 || b.h > v.h * 1.3) return false;
  if (b.w * b.h > 0.25 * docArea()) return false;
  return !!el.querySelector('a[href], img, picture, iframe, video') || el.matches('a[href]');
}

async function resolveSeeds(seeds: Seeds, opts: DiscoverOptions): Promise<Map<Element, Found>> {
  const out = new Map<Element, Found>();
  const add = (el: Element | null, kind: CandidateKind, extra: Partial<Found> = {}) => {
    // A known (tracked) region comes back only with a disclosure label of its own: a card first
    // found as one of a list, before its label was reached, is judged again as a labelled unit.
    if (!el || (opts.isKnown(el) && !(extra.label && extra.labelUnit))) return;
    const prev = out.get(el);
    if (prev) {
      if (KIND_RANK[kind] > KIND_RANK[prev.kind]) prev.kind = kind;
      // A label element beats an attribute-only label (an aria-label on the card itself): the
      // element says where the disclosure sits, which the unit checks need.
      if (extra.label && (!prev.label || (!prev.label.el && extra.label.el))) prev.label = extra.label;
      if (extra.list && !prev.list) prev.list = extra.list;
      if (extra.labelUnit) prev.labelUnit = true;
      if (extra.unitTrace && !prev.unitTrace) prev.unitTrace = extra.unitTrace;
      return;
    }
    out.set(el, { el, kind, fixed: false, ...extra });
  };
  let sliceStart = performance.now();
  const tick = async () => {
    if (performance.now() - sliceStart > opts.sliceMs) {
      await yieldToMain();
      sliceStart = performance.now();
    }
  };

  for (const f of seeds.frames) {
    const b = box(f);
    if (b.w * b.h < 2500 || b.w < 40 || b.h < 30) continue; // tracking pixels: nothing visible to hide
    add(tightWrapper(f, seeds.lists), 'iframe');
    await tick();
  }
  for (const b of seeds.banners) {
    if (!checkoutStrip(b)) add(tightWrapper(b, seeds.lists), 'banner');
    await tick();
  }
  for (const l of seeds.labels) {
    const start = l.attr ? l.el : (l.el.parentElement ?? l.el);
    const own = l.attr && substantial(l.el, box(l.el), l.text.length);
    // A complete button offer can have fewer than 50 characters and no
    // link or picture. Only propose the label's immediate card, never a
    // larger ancestor on the strength of those buttons.
    const offer = !l.attr && !l.slot && actionCard(start, l.el) === 'offer';
    // A slot drawing its own caption (::before "ADVERTISEMENT" on the slot box) is the tight block.
    const tightUnit = own || l.slot ? l.el : offer ? start : labelRegion(start, l.text.length, seeds.lists);
    // The unit the label belongs to: the card/result it sits in, or the tight block it captions.
    let region: Element | null = own ? l.el : unitOfLabel(l.el, tightUnit);
    if (offer && region !== start) {
      opts.trace?.(l.el, 'action card does not own the proposed unit');
      await tick();
      continue;
    }
    // A disclosure word only makes a region when it marks a placement (placement.ts): not
    // content (a table cell, prose, a heading, a kicker…) and with evidence of an ad.
    if (region && l.text && classifyLabel(l.text, l.attr ? undefined : langOf(l.el))?.strength === 'strong') {
      // A label inside an ad slot belongs to the slot: never to a row, list item or section
      // that also holds the site's own stories (B1b).
      // Content-word vetoes look at the unit as found too: a word that titles a section does not
      // become a label because the section was then shrunk around it.
      const wide = l.attr ? null : labelVeto(l.el, region, l.text);
      if (!l.attr) {
        const fit = fitUnit(region, l.el);
        if (fit !== region) {
          opts.trace?.(l.el, fit ? `unit shrunk to the slot: ${region.tagName.toLowerCase()} holds the site's stories` : `label's unit holds the site's stories`);
          region = fit;
        }
        if (region) {
          const part = advertPart(region, l.el);
          if (part !== region) {
            opts.trace?.(l.el, `unit shrunk to the advert: ${region.tagName.toLowerCase()} also holds something of the site's`);
            region = part;
          }
        }
      }
      const veto = wide ?? (!region || l.attr ? null : labelVeto(l.el, region, l.text));
      const placed = !region || veto ? null : labelPlacement(region, l.attr ? null : l.el, offer && region === start);
      if (!placed) {
        opts.trace?.(l.el, `label "${l.text}" not a disclosure: ${veto ?? (region ? 'no evidence of a placement' : 'no unit')}`);
        await tick();
        continue;
      }
    }
    // A label in a component of its own, with the card's picture and link drawn by another (F12).
    if (!region && !l.attr && l.el.getRootNode() instanceof ShadowRoot && classifyLabel(l.text, langOf(l.el))?.strength === 'strong') {
      const unit = composedUnit(l.el);
      if (unit) {
        add(unit, 'labelled', { label: { text: l.text, el: null }, labelUnit: true, composed: true, unitTrace: 'drawn by several components' });
        await tick();
        continue;
      }
    }
    // A rail title above its block ("From our partners", then a row of tiles): the block after
    // the title is the region; the title reaches it as a caption (describe.ts).
    const rail = !region && !l.attr ? railBelow(l.el, l.text) : null;
    if (rail) {
      add(rail, 'labelled');
      await tick();
      continue;
    }
    if (!region) opts.trace?.(l.el, `label "${l.text}" has no region (tight ${tightUnit ? tightUnit.tagName : '-'}; ${unitTrace.get(l.el) ?? ''})`);
    else opts.trace?.(l.el, `label "${l.text}" → ${region.tagName.toLowerCase()}.${[...region.classList].slice(0, 2).join('.')}`);
    const caption = region?.matches('a[href]') && adjacentCaption(region);
    const labelEl = caption && caption.contains(l.el) ? caption : l.el;
    add(region, 'labelled', { label: { text: l.text, el: l.attr ? null : labelEl }, labelUnit: !!region && !own, unitTrace: unitTrace.get(l.el) });
    await tick();
  }
  for (const a of seeds.offsite) {
    add(offsiteRegion(a, seeds.lists), 'offsite');
    await tick();
  }
  for (const f of seeds.fixed) {
    const found = out.get(f);
    if (found) found.fixed = true;
    else add(f, 'overlay', { fixed: true });
    await tick();
  }
  // A first look limited to a band takes only the cards in it: a card outside was not walked,
  // so its label (if any) was not seen, and it would be judged as an unlabelled card.
  const inBand = (b: Box) => !opts.band || (b.y + b.h >= opts.band.top && b.y <= opts.band.bottom);
  for (const [list, g] of seeds.lists) {
    for (const m of g.members) {
      if (seeds.lists.has(m)) continue; // a row of cards: its children are the cards
      const b = box(m);
      if (!inBand(b)) continue;
      if (isCard(m, b)) add(m, 'card', { list });
    }
    for (const o of g.odd) {
      if (seeds.lists.has(o)) continue;
      const b = box(o);
      if (!inBand(b)) continue;
      if (isCard(o, b) || (b.w >= 120 && b.h >= 48 && o.querySelector('iframe'))) add(o, 'odd-card', { list });
    }
    await tick();
  }
  // Mark fixed-position regions resolved from other seeds.
  for (const f of out.values()) {
    if (!f.fixed) {
      const pos = getComputedStyle(f.el).position;
      f.fixed = pos === 'fixed' || pos === 'sticky';
    }
  }
  return out;
}

// ------------------------------------------------------------------ pass 3

async function dedupe(found: Map<Element, Found>, opts: DiscoverOptions): Promise<Found[]> {
  type Item = { f: Found; b: Box; area: number; dropped: boolean };
  const items: Item[] = [];
  let sliceStart = performance.now();
  const tick = async () => {
    if (performance.now() - sliceStart > opts.sliceMs) {
      await yieldToMain();
      sliceStart = performance.now();
    }
  };
  for (const f of found.values()) {
    const b = box(f.el);
    if (b.w < 2 || b.h < 2) continue;
    // A slot beside another embed (a comments or weather frame, for
    // example) must stay separate even on a partial scan of their list.
    const frames = f.el.querySelectorAll('iframe');
    if (frames.length > 1) {
      const visible = [...frames].filter((frame) => box(frame).w * box(frame).h >= 2500);
      if (visible.some(slotFrame) && !visible.every(slotFrame)) continue;
    }
    const pr = protectedReason(f.el, b, f.fixed, !!f.labelUnit, f.label?.el ?? null);
    if (pr) {
      opts.trace?.(f.el, `protected: ${pr} (${f.kind})`);
      continue;
    }
    items.push({ f, b, area: b.w * b.h, dropped: false });
    await tick();
  }
  // What lies inside a unit drawn by several components is part of it.
  const composed = new Set(items.filter((x) => x.f.composed).map((x) => x.f.el));
  if (composed.size) for (const it of items) for (let p = composedParent(it.f.el); p && !it.dropped; p = composedParent(p)) it.dropped = composed.has(p);
  // Containment by walking ancestors (O(n·depth)), not by comparing every pair.
  const byEl = new Map<Element, Item>();
  for (const it of items) byEl.set(it.f.el, it);
  const inner = new Map<Item, Item[]>();
  for (const it of items) {
    for (let p = it.f.el.parentElement; p; p = p.parentElement) {
      const outer = byEl.get(p);
      if (outer) {
        const arr = inner.get(outer);
        if (arr) arr.push(it);
        else inner.set(outer, [it]);
      }
    }
  }
  items.sort((a, b) => b.area - a.area);
  for (const outer of items) {
    if (outer.dropped) continue;
    const kids = (inner.get(outer) ?? []).filter((x) => !x.dropped).sort((a, b) => b.area - a.area);
    if (!kids.length) continue;
    const semantic = !!outer.f.list || outer.f.kind === 'card' || outer.f.kind === 'odd-card' || outer.f.kind === 'labelled';
    // A box holding a labelled unit and more (a story column with one paid teaser, a grid row):
    // the unit is the region, and the box is not one unit with it.
    if (kids.some((k) => k.f.labelUnit)) {
      outer.dropped = true;
      opts.trace?.(outer.f.el, `dropped: holds a labelled unit (${outer.f.kind})`);
      await tick();
      continue;
    }
    // A container is one unit with what's inside it only when that is most of it. A page
    // section (a list "zone", a sticky rail) that merely contains a small ad slot is not an
    // ad: keep the slot as its own region and drop the container, so the slot's label never
    // becomes the container's.
    const top = kids.filter((k) => !kids.some((o) => o !== k && o.f.el.contains(k.f.el)));
    const covered = top.reduce((a, k) => a + k.area, 0);
    // Only an ad slot (a frame or slot-shaped box) can make its container "not one unit";
    // links and cards inside a labelled box are that box's content.
    const slotKids = top.some((k) => k.f.kind === 'iframe' || k.f.kind === 'banner');
    let mostly = !slotKids || outer.area <= covered * 2.2;
    // Site stories around an ad slot ("More from…" strips, homepage units): the slot is the
    // region, not the strip.
    if (mostly && slotKids) {
      let siteLinks = 0;
      for (const a of outer.f.el.querySelectorAll('a[href]')) {
        if (top.some((k) => k.f.el.contains(a))) continue;
        if (!isOffsite(hostOfUrl(a.getAttribute('href'))) && ++siteLinks >= 2) break;
      }
      if (siteLinks >= 2) mostly = false;
    }
    // Round 10: anything of the site's beside the advert keeps the advert as its own region.
    // (A picture of an advert's shape inside a product card is no slot: only a named box or a
    // frame in a slot is taken for the advert here.)
    const adverts = top.filter((k) => (k.f.kind === 'iframe' || k.f.kind === 'banner') && isSlot(k.f.el));
    const siteToo = adverts.length > 0 && !outer.f.labelUnit && siteBeside(outer.f.el, adverts.map((k) => k.f.el));
    if (siteToo) mostly = false;
    // A unit that owns its label (units.ts already ruled out sections and slots inside larger
    // blocks) keeps a picture or slot inside it, unless the label is that slot's own caption.
    const ownUnit = !!outer.f.labelUnit && !!outer.f.label?.el && !top.some((k) => (k.f.kind === 'iframe' || k.f.kind === 'banner') && k.f.el.contains(outer.f.label!.el!));
    if ((semantic || outer.f.fixed) && !mostly && !ownUnit) {
      outer.dropped = true;
      opts.trace?.(outer.f.el, `dropped: section around a slot (${outer.f.kind})`);
    } else if (semantic) {
      // A card or labelled block is one unit: absorb what's inside it.
      for (const x of kids) {
        x.dropped = true;
        opts.trace?.(x.f.el, `absorbed by ${outer.f.kind} ${outer.f.el.tagName}`);
        if (!outer.f.label && x.f.label) outer.f.label = x.f.label;
        if (KIND_RANK[x.f.kind] > KIND_RANK[outer.f.kind] && x.f.kind === 'labelled') outer.f.kind = 'labelled';
      }
    } else if (kids.length >= 2 && !outer.f.fixed) {
      outer.dropped = true; // a container of several candidates is not one region
      opts.trace?.(outer.f.el, `dropped: holds several candidates (${outer.f.kind})`);
    } else if (siteToo) {
      outer.dropped = true;
      opts.trace?.(outer.f.el, `dropped: holds something of the site's beside an advert (${outer.f.kind})`);
    } else if (!outer.f.fixed && outer.f.kind === 'banner' && kids[0]!.f.kind === 'iframe' &&
        !outer.f.el.textContent?.trim() && !hasAdName(outer.f.el) &&
        getComputedStyle(outer.f.el).position === 'static') {
      // A wrapper may happen to have banner dimensions too. Preserve
      // the slot's identity, so late siblings can reclaim the wrapper.
      outer.dropped = true;
      opts.trace?.(outer.f.el, 'dropped: empty wrapper around a frame');
    } else if (outer.f.fixed || outer.area <= kids[0]!.area * 1.8) {
      for (const x of kids) {
        x.dropped = true;
        opts.trace?.(x.f.el, `absorbed by ${outer.f.kind} ${outer.f.el.tagName}`);
      }
    } else {
      outer.dropped = true;
      opts.trace?.(outer.f.el, `dropped: larger than its one candidate (${outer.f.kind})`);
    }
    await tick();
  }
  const out: Found[] = [];
  const seen = new Set<Element>();
  for (const x of items) {
    if (x.dropped) continue;
    const host = shadowHostFor(x.f.el);
    if (host) {
      if (seen.has(host) || opts.isKnown(host)) continue;
      x.f.content = x.f.el;
      x.f.el = host;
    }
    seen.add(x.f.el);
    out.push(x.f);
  }
  return out;
}

/**
 * The shadow host a region fills, if any: the region is the shadow root's content, apart from
 * at most a short caption ("Advertisement") and styles. Hiding inside a shadow root would leave
 * the host's box and caption on the page, and the page's styles don't reach in there.
 */
export function shadowHostFor(el: Element): Element | null {
  let cur = el;
  let host: Element | null = null;
  for (let depth = 0; depth < 4; depth++) {
    const root = cur.getRootNode();
    if (!(root instanceof ShadowRoot) || cur.parentElement) break;
    const b = box(cur);
    const hb = box(root.host);
    // A block host is often wider than its centred slot; the other children are checked below.
    if (hb.w > b.w * 1.6 + 40 || hb.h > b.h * 1.35 + 48) break;
    let extra = 0;
    let ok = true;
    for (const c of root.children) {
      if (c === cur || SKIP_TAGS.has(c.tagName) || c.tagName === 'SLOT') continue;
      const cb = box(c);
      if (cb.h < 2) continue;
      extra += (c.textContent ?? '').replace(/\s+/g, ' ').trim().length;
      if (cb.h > 40 || extra > 60 || c.querySelector('a[href], img, iframe, video')) ok = false;
    }
    if (!ok) break;
    host = cur = root.host;
  }
  return host;
}
