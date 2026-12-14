/** A slot-sized box with no text of its own beyond what CSS draws (its caption). */
function slotCaptioned(el: Element, b: { w: number; h: number }): boolean {
  if (b.w < 250 || b.h < 90 || b.w * b.h < 60000) return false;
  if ((el.textContent ?? '').replace(/\s+/g, '').length > 0) return false;
  for (const c of el.querySelectorAll('*')) if (!c.matches('div, span, ins, iframe, img, picture, video, a, source, canvas, script, style, noscript')) return false;
  return true;
}

/**
 * Build a CandidateDescriptor for a region. Reads only what is visible or
 * structural; never form values, never full URLs (hosts only), never data-*
 * attributes.
 */
import { MAX_TEXT, stripUrls } from '../shared/descriptor.ts';
import { AD_INFO_ARIA, bareLabel, type LabelMatch } from '../shared/labels.ts';
import type { CandidateDescriptor, FrameInfo, FrameSelf, LabelInfo, LabelSource, RegionFacts } from '../shared/types.ts';
import {
  box,
  classifyEmbed,
  classifyLabel,
  langOf,
  docSize,
  hasAdName,
  headingLabel,
  hostOfUrl,
  inArticleFlow,
  inNavigation,
  isAdShaped,
  isControlText,
  isDialogLike,
  isLinkList,
  isOffsite,
  labelText,
  shown,
  linkHost,
  matchDisclosureSentence,
  nameTokens,
  ownText,
  playerIsPartOfUnit,
  shapeKey,
  viewport,
} from './dom.ts';
import type { Found } from './discover.ts';
import { paidArticle, paidPlacement } from './paidPlacement.ts';
import { adjacentCaption, reservedSlotAndSite, slotAndSite } from './furniture.ts';
import { siteKey } from '../shared/patterns.ts';
import { disclosedFrameOffer } from '../shared/policy.ts';
import { composedFacts } from './composed.ts';
import { actionCard, adInfoBeside, fitUnit, labelPlacement, labelVeto, leavesSite, ordinaryNeighbours } from './placement.ts';
import { fieldValue, GATE_AD_AT, GATE_MID_AT, gateScore, nativeWord, ownMerits, polysemousNotSlot, bareWordNoEvidence, titleWord } from './gateModel.ts';
import { pairedProduct } from './paidVideo.ts';
import { chipRow } from './placement.ts';
import { gateExtras, gateFeatures } from './gate.ts';
import { checkoutStripBadge, catalogueField, declaredProduct, declaredRetailBadge, retailOffer, sponsoredRange, shopDisclosure, sponsorshipAppeal } from './shop.ts';
import { amongLogos } from './logos.ts';
import { captionsBelow, holdsLabelBlock, holdsLabelledItem, inLargerSection, storySection, ownsLabel, siteStories } from './units.ts';

function visibleText(el: Element): string {
  // innerText respects CSS visibility and excludes <input> values.
  let raw = el instanceof HTMLElement ? el.innerText : (el.textContent ?? '');
  // A web component's own text lives in its shadow root (innerText doesn't enter it).
  if (el.shadowRoot) for (const c of el.shadowRoot.children) if (c instanceof HTMLElement && c.tagName !== 'STYLE') raw = `${c.innerText} ${raw}`;
  return stripUrls(raw.slice(0, 1200)).replace(/\s+/g, ' ').trim();
}

function coarsePos(b: { x: number; y: number; w: number; h: number }, fixed: boolean): string {
  const v = viewport();
  let vert: string;
  if (fixed) {
    const cy = b.y + b.h / 2;
    vert = cy < v.h * 0.25 ? 'top' : cy > v.h * 0.75 ? 'bottom' : 'middle';
  } else {
    const d = docSize();
    const absY = b.y + window.scrollY + b.h / 2;
    const r = absY / Math.max(1, d.h);
    vert = absY < v.h * 0.6 ? 'top' : r < 0.4 ? 'upper' : r < 0.7 ? 'middle' : r < 0.9 ? 'lower' : 'bottom';
  }
  const cx = b.x + b.w / 2;
  const horiz = b.w >= v.w * 0.8 ? 'full' : cx < v.w * 0.33 ? 'left' : cx > v.w * 0.67 ? 'right' : 'center';
  return `${vert}-${horiz}`;
}

/** Text of a CSS ::before/::after `content` value ('"Sponsored"' → 'Sponsored'). */
function pseudoText(el: Element): string {
  let out = '';
  for (const which of ['::before', '::after']) {
    const c = getComputedStyle(el, which).content;
    if (!c || c === 'none' || c === 'normal') continue;
    for (const m of c.matchAll(/"((?:[^"\\]|\\.)*)"/g)) out += m[1];
  }
  return out;
}

const RANK: Record<LabelSource, number> = { own: 4, pseudo: 3, aria: 2, caption: 1, heading: 0 };

function better(a: LabelInfo | null, b: LabelInfo): boolean {
  if (!a) return true;
  if (a.strength !== b.strength) return b.strength === 'strong';
  return RANK[b.source] > RANK[a.source];
}

const ITEM_DISCLOSURE = /^(?:sponsored|promoted|gesponsert|sponsorisé|patrocinado|sponsorizzato)\s+(?:post|ad|story|article|listing|result|tweet|video|beitrag|publication|publicación|contenuto)$/i;

/** The best disclosure label of a region, with where it came from, and its element (if inside). */
function findLabel(f: Found, el: Element, b: ReturnType<typeof box>, listHeading: string): { info: LabelInfo | null; el: Element | null } {
  const place = (lb: Element): LabelInfo['where'] => {
    const r = box(lb);
    const rel = (r.y + r.h / 2 - b.y) / Math.max(1, b.h);
    return rel < 0.3 ? 'top' : rel > 0.7 ? 'bottom' : 'inside';
  };
  const st: { best: LabelInfo | null; el: Element | null } = { best: null, el: null };
  const offer = (m: LabelMatch | null, source: LabelSource, where: LabelInfo['where'], at: Element | null = null) => {
    if (!m) return;
    const cand: LabelInfo = { text: m.text, strength: m.strength, source, where };
    if (better(st.best, cand)) {
      st.best = cand;
      st.el = at;
    }
  };
  const visit = (e: Element, pseudoBudget: { n: number }) => {
    if (inNavigation(e)) return;
    // Only what a person can see is a disclosure (checked lazily: most elements match nothing).
    const seen = (m: LabelMatch | null, source: LabelSource, where: LabelInfo['where']) => {
      if (m && shown(e)) offer(m, source, where, e);
    };
    const t = labelText(e);
    if (t !== null && t.trim()) {
      const m = headingLabel(e, classifyLabel(t, langOf(e)));
      if (m && !isControlText(e, m.text, m.strength === 'strong')) seen(m, 'own', place(e));
    } else if (e.childElementCount <= 1) {
      const own = ownText(e);
      if (own.length > 60 && own.length <= 220) {
        const d = matchDisclosureSentence(own);
        if (d) seen({ text: d, strength: 'weak' }, 'own', place(e));
      }
    }
    const a = e.getAttribute('aria-label') ?? e.getAttribute('title');
    if (a && a.length <= 48) {
      // An attribute that names a heading or a section titles content ("Sponsored
      // expeditions" on an encyclopedia section): strong only when it is a bare disclosure.
      const m = classifyLabel(a);
      // A feed item named for what it is ("Sponsored post" on an <article>) is disclosed by it.
      const item = e === el && ITEM_DISCLOSURE.test(a.trim()) && e.matches('article, [role=article], li');
      const titles = !item && !!m && m.strength === 'strong' && !bareLabel(a) && (e.matches(`section, article, ${HEADING}`) || !!e.querySelector(HEADING));
      seen(titles ? { ...m, strength: 'weak' } : headingLabel(e, m), 'aria', place(e));
    }
    if (pseudoBudget.n > 0 && e.childElementCount <= 3) {
      pseudoBudget.n--;
      const p = pseudoText(e);
      if (p && p.length <= 48) seen(classifyLabel(p), 'pseudo', place(e));
    }
  };
  const budget = { n: 80 };
  visit(el, budget);
  let checked = 0;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n && checked < 300; n = walker.nextNode(), checked++) {
    visit(n as Element, budget);
    if (st.best?.strength === 'strong' && st.best.source === 'own') break;
  }
  // The label found at discovery, if it still says so: a recycled feed node refills its label
  // line in place ("TyreCo · Promoted" becomes "u/user5 · 5h"), so the text is read again from
  // the current DOM, never taken from the discovery record (reviewer 3's B2).
  if (!st.best && f.label && el.contains(f.label.el ?? el) && stillSays(f.label, el)) {
    const m = classifyLabel(f.label.text) ?? (f.label.text === 'affiliate disclosure' ? { text: f.label.text, strength: 'weak' as const } : null);
    offer(m, f.label.el ? 'own' : 'aria', f.label.el ? place(f.label.el) : 'attribute', f.label.el);
  }
  // A caption immediately before the region ("Advertisement" above an ad slot).
  const caption = el.matches('a[href]') && f.labelUnit ? adjacentCaption(el) : null;
  const prev = caption ?? el.previousElementSibling;
  if (prev && (prev === caption || prev.childElementCount <= 1) && box(prev).h <= 40 && shown(prev) && !prev.querySelector('iframe, img, a[href], embed, object') && !inNavigation(prev)) {
    const t = (prev.textContent ?? '') || pseudoText(prev);
    offer(classifyLabel(t), 'caption', 'top');
  }
  if (!st.best) {
    const t = pseudoText(el.parentElement ?? el);
    if (t && el.parentElement && el.parentElement.childElementCount <= 2) offer(classifyLabel(t), 'caption', 'top');
  }
  // The heading of the list/widget the region belongs to ("You may also like", "Sponsored links").
  if (listHeading) offer(classifyLabel(listHeading), 'heading', 'top');
  return { info: st.best, el: st.el };
}

function stillSays(label: { text: string; el: Element | null }, region: Element): boolean {
  const same = (t: string | null | undefined) => !!t && (t === label.text || classifyLabel(t)?.text === label.text || (label.text === 'affiliate disclosure' && /affiliate/i.test(t)));
  if (label.el) {
    const e = label.el;
    return same(labelText(e)) || same(e.textContent) || same(pseudoText(e)) || same(ownText(e).length > 60 ? matchDisclosureSentence(ownText(e)) : null) ||
      ['aria-label', 'title', 'alt'].some((a) => same(e.getAttribute(a)));
  }
  for (const e of [region, ...region.querySelectorAll('[aria-label], [title], [alt]')].slice(0, 80)) {
    if (['aria-label', 'title', 'alt'].some((a) => same(e.getAttribute(a)))) return true;
  }
  return false;
}

// Whole menu entries only. A headline about advertiser identity is content,
// even when the publisher initially keeps the link in a closed drawer.
const AD_MENU_ENTRY = /^(?:ad settings|see more ads|(?:[\p{L}\d.-]{1,30} )?advertiser identity verification program(?:me)?)$/iu;

/** In a paid product carousel the disclosure button, arrows and closed
 * settings menu are controls, not additional product destinations. Verify
 * each illustrated link independently before discounting such controls.
 * A real story link, including a link to a named fragment, still counts. */
function carouselControls(anchors: Element[]): Set<Element> | undefined {
  if (anchors.length < 4 || anchors.length > 80) return;
  if (!anchors.some(a => a.matches('a[href="#"][role=button]') || a.textContent?.trim().toLowerCase() === 'ad settings')) return;
  const controls = new Set<Element>();
  const menu: Element[] = [];
  const products = new Set<string>();
  let otherDestination = false;
  for (const a of anchors) {
    if (!(a instanceof HTMLAnchorElement)) return;
    const href = a.getAttribute('href');
    if (href === '#' && a.getAttribute('role') === 'button') {
      const name = a.getAttribute('aria-label') || a.title || a.textContent?.trim();
      if ((!name || AD_INFO_ARIA.test(name)) && !a.matches('[aria-labelledby]') && !a.querySelector('img')) controls.add(a);
      else return;
    } else if (/^https?:$/.test(a.protocol) && /\/(?:aclick|aclk|adclick|sspa\/click)\/?$/i.test(a.pathname) && a.search) {
      if (a.querySelector('img')) products.add(a.href);
    } else if (a.querySelector('img') && /^https?:$/.test(a.protocol)) {
      return;
    } else if (!a.childElementCount && !a.matches('[aria-label],[aria-labelledby],[role],[title]') &&
        AD_MENU_ENTRY.test(a.textContent?.trim() ?? '') &&
        leavesSite(a) && !shown(a)) {
      menu.push(a);
    } else {
      otherDestination = true;
    }
  }
  // Closed menu links can be the only external URLs, even when the
  // browser first routes them through the page's own redirect service.
  // A single other destination keeps the entire set in the count.
  if (!otherDestination) for (const a of menu) controls.add(a);
  return products.size >= 3 ? controls : undefined;
}

function linkInfo(el: Element): CandidateDescriptor['links'] & { distinct: number; siteTargets: number } {
  const anchors = el.matches('a[href]') ? [el, ...el.querySelectorAll('a[href]')] : [...el.querySelectorAll('a[href]')];
  if (el.shadowRoot) anchors.push(...el.shadowRoot.querySelectorAll('a[href]'));
  const controls = carouselControls(anchors);
  const hosts: string[] = [];
  const all = new Set<string>();
  // Distinct same-site pages linked (path only, never stored or sent): an image and a headline
  // pointing at one story count once, so one card is one target and a row of stories is several.
  const targets = new Set<string>();
  let offsite = 0;
  let total = 0;
  for (const a of anchors.slice(0, 80)) {
    if (controls?.has(a)) continue;
    const host = linkHost(a.getAttribute('href'));
    if (!host) continue;
    total++;
    if (isOffsite(host)) {
      offsite++;
      all.add(host);
      if (!hosts.includes(host) && hosts.length < 3) hosts.push(host);
    } else {
      try {
        targets.add(new URL(a.getAttribute('href') ?? '', location.href).pathname);
      } catch {
        /* unparsable href: counted in total only */
      }
    }
  }
  return { total, offsite, hosts, distinct: all.size, siteTargets: targets.size };
}

/** Round 7: the latest merged self-report of each child frame element (content/frameSelf.ts). */
export const frameSelves = new WeakMap<Element, FrameSelf>();

// Keep this context on the measured description, not on a reusable DOM
// node. A changed header or removal of ordinary peers can revoke the sale.
const offerLists = new WeakMap<RegionFacts, Element>();
export function isActionCard(facts?: RegionFacts): boolean {
  return !!facts && offerLists.has(facts);
}

export function lostOfferContext(unit: Element, facts: RegionFacts | undefined, checked: Map<Element, Map<string, boolean>>): boolean {
  const list = facts && offerLists.get(facts);
  if (!list) return false;
  if (unit.parentElement !== list || list.childElementCount > 48) return true;
  let types = checked.get(list);
  if (!types) checked.set(list, types = new Map());
  if (!types.has(unit.tagName)) types.set(unit.tagName, ordinaryNeighbours(unit, list));
  return !types.get(unit.tagName);
}

export function frameInfo(el: Element): FrameInfo | null {
  const f = el.matches('iframe, embed, object') ? el : el.querySelector('iframe, embed, object');
  if (!f) return null;
  const src = f.getAttribute('src') ?? f.getAttribute('data') ?? '';
  const host = hostOfUrl(src);
  const title = (f.getAttribute('title') || f.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const allow = f.getAttribute('allow') ?? '';
  return {
    host,
    offsite: host ? isOffsite(host) : false,
    title,
    embed: classifyEmbed(title),
    fullscreen: f.hasAttribute('allowfullscreen') || f.hasAttribute('webkitallowfullscreen') || /\bfullscreen\b/.test(allow),
    ...(/\bencrypted-media\b/.test(allow) && /\bpicture-in-picture\b/.test(allow) ? { player: true } : {}),
    ...(frameSelves.has(f) ? { self: frameSelves.get(f)! } : {}),
  };
}

const HEADING = 'h1, h2, h3, h4, h5, h6, [role=heading]';
const peerInfo = new WeakMap<Element, { labelled: number; offsite: number; peers: number }>();

function asHeading(el: Element): string {
  let h: Element | null = el.matches(HEADING) ? el : null;
  // A tiny header wrapper whose only content is a heading counts too.
  if (!h && el.childElementCount === 1 && el.firstElementChild!.matches(HEADING) && (el.textContent ?? '').trim() === (el.firstElementChild!.textContent ?? '').trim()) h = el.firstElementChild;
  return h ? (h.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 70) : '';
}

const trivial = (e: Element) => !(e.textContent ?? '').trim() && !e.querySelector('img, iframe, video, picture, svg, canvas');

/**
 * The heading a block sits directly under. Only a heading that is the block's own title
 * counts: the first child of a list, or the nearest non-empty previous sibling if that is a
 * heading. A heading inside an earlier sibling block (another card's title) never counts.
 */
export function nearbyHeading(start: Element): string {
  const first = start.firstElementChild;
  if (first) {
    const t = asHeading(first);
    if (t) return t;
  }
  let node: Element | null = start;
  for (let depth = 0; depth < 3 && node; depth++) {
    let sib = node.previousElementSibling;
    while (sib && trivial(sib)) sib = sib.previousElementSibling;
    if (sib) return asHeading(sib); // the nearest real sibling decides: heading or nothing
    node = node.parentElement;
    if (!node || node === document.body || node.matches('main, article, [role=main]')) break;
  }
  return '';
}

/**
 * The heading over a row of look-alike items, for an item of the row ("Partner Sponsors" over a
 * grid of logo tiles): the item's own nearest heading is its neighbour tile, not a heading.
 */
function groupHeading(el: Element): string | undefined {
  const p = el.parentElement;
  if (!p || p === document.body) return undefined;
  let alike = 0;
  for (const c of p.children) if (c !== el && c.tagName === el.tagName) alike++;
  if (alike < 2) return undefined;
  return nearbyHeading(p) || undefined;
}

function siblingContext(f: Found, el: Element, heading: string): string {
  const ctx = siblingContextInner(f, el);
  return heading ? `${ctx}; under heading '${heading}'` : ctx;
}

function siblingContextInner(f: Found, el: Element): string {
  const parent = el.parentElement;
  if (!parent) return '';
  if (f.list || f.kind === 'card' || f.kind === 'odd-card') {
    const key = shapeKey(el);
    const kids = [...parent.children].filter((c) => c.tagName !== 'SCRIPT' && c.tagName !== 'STYLE' && c.tagName !== 'TEMPLATE');
    const similar = kids.filter((c) => shapeKey(c) === key);
    const others = kids.filter((c) => c !== el);
    const parts: string[] = [];
    if (f.kind === 'odd-card' || similar.length < 3) {
      const majority = mostCommon(others.map(shapeKey));
      parts.push(`one of ${kids.length} items in a list; its markup differs from the ${majority.count} similar items around it`);
    } else {
      parts.push(`item ${similar.indexOf(el) + 1} of ${similar.length} similar list items`);
    }
    // Compare with peers: labelled peers make an unlabelled item look organic, and vice versa.
    const peers = (similar.length >= 3 ? similar : others).filter((c) => c !== el).slice(0, 16);
    if (peers.length) {
      const labelled = peers.filter((s) => hasLabel(s)).length;
      const offPeers = peers.filter((s) => offsiteMajority(s)).length;
      peerInfo.set(el, { labelled, offsite: offPeers, peers: peers.length });
      const mine = hasLabel(el);
      if (mine && labelled === 0) parts.push('it is the only item with a disclosure label');
      else if (mine) parts.push(`${labelled} other items also carry a label`);
      else if (labelled > 0) parts.push(`${labelled} other items carry a disclosure label but this one does not`);
      const mineOff = offsiteMajority(el);
      if (mineOff && offPeers <= peers.length / 4) parts.push('its links leave the site while the other items link within it');
      else if (mineOff && offPeers >= peers.length * 0.75) parts.push('like the other items, it links to other sites');
    }
    return parts.join('; ');
  }
  const land = parent.closest('article, aside, header, footer, section, [role=complementary]');
  const where = land ? (land.tagName === 'SECTION' ? 'a section' : land.getAttribute('role') === 'complementary' ? 'sidebar' : land.tagName.toLowerCase()) : 'page';
  const prev = describeSibling(el.previousElementSibling);
  const next = describeSibling(el.nextElementSibling);
  return `inside ${where}; before: ${prev}; after: ${next}`;
}

function describeSibling(s: Element | null): string {
  if (!s) return 'nothing';
  const t = s.tagName.toLowerCase();
  const len = (s.textContent ?? '').trim().length;
  if (/^h[1-6]$/.test(t)) return 'heading';
  if (t === 'p') return len > 80 ? 'paragraph' : 'short text';
  return len > 200 ? `${t} with text` : t;
}

/** Does `el` hold two or more look-alike items, or three or more of the site's stories? */
function holdsSeveralItems(el: Element): boolean {
  if (el.querySelectorAll('article, li, [role=article]').length >= 2) return true;
  return siteStories(el).own >= 3;
}

/** Does a list item carry a disclosure label of its own (text, styled, or aria)? */
function hasLabel(el: Element): boolean {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT);
  let i = 0;
  let pseudo = 12;
  for (let n = w.nextNode(); n && i < 80; n = w.nextNode(), i++) {
    const e = n as Element;
    const t = labelText(e);
    if (t !== null && t.trim()) {
      const m = classifyLabel(t);
      if (m && !isControlText(e, m.text, m.strength === 'strong') && shown(e)) return true;
    }
    const a = e.getAttribute('aria-label');
    if (a && a.length <= 48 && classifyLabel(a) && shown(e)) return true;
    if (pseudo > 0 && e.childElementCount === 0 && !(e.textContent ?? '').trim()) {
      pseudo--;
      const p = pseudoText(e);
      if (p && classifyLabel(p) && shown(e)) return true;
    }
  }
  return false;
}

function offsiteMajority(el: Element): boolean {
  const l = linkInfo(el);
  return l.total > 0 && l.offsite / l.total >= 0.5;
}

function mostCommon(keys: string[]): { key: string; count: number } {
  const m = new Map<string, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  let best = { key: '', count: 0 };
  for (const [key, count] of m) if (count > best.count) best = { key, count };
  return best;
}

/** Round 9: the gate score that is enough for a picture card leading off the site (describe()). */
const CARD_AT = 0.9;

/** A responsive banner under a verified, directly adjacent disclosure. */
export function disclosedBanner(d: CandidateDescriptor): boolean {
  const f = d.facts;
  return d.label?.source === 'caption' && d.label.strength === 'strong' && f?.placement === 'offsite' &&
    (f.gate ?? 0) >= CARD_AT && !!f.gateX && !!gateExtras.get(f.gateX)?.splitBanner;
}

// Paid search cards often have no picture. Require a standalone, small leading
// disclosure, a single outgoing result heading and a paid-click identifier.
// This only supplies card evidence. All vetoes, field and content checks remain.
function paidResult(unit: Element, label: Element): boolean {
  if (!/^ads?$/i.test(label.textContent?.trim() ?? '') || label.closest('a, h1, h2, h3, h4, h5, h6, [role=heading]')) return false;
  if (unit.firstElementChild !== label || parseFloat(getComputedStyle(label).fontSize) > 14) return false;
  const heading = unit.querySelector('h2, h3, [role=heading]');
  const link = unit.querySelector<HTMLAnchorElement>('a[href]');
  if (!link || !heading || !(link.contains(heading) || heading.contains(link)) || !/^https?:$/.test(link.protocol)) return false;
  return /[?&](?:gclid|msclkid|dclid|gbraid|wbraid)=[a-z0-9_-]+(?:&|$)/i.test(link.search);
}
/** Does `el` show a picture of card size (an image, or one drawn as a background)? */
export function largePicture(el: Element): boolean {
  const big = (e: Element) => {
    const r = box(e);
    return r.w >= 90 && r.h >= 60;
  };
  for (const m of el.querySelectorAll('img, picture, video')) if (big(m)) return true;
  let n = 0;
  for (const e of el.querySelectorAll('div, span, a, figure')) {
    if (++n > 40) break;
    if (big(e) && /url\(/.test(getComputedStyle(e).backgroundImage)) return true;
  }
  return false;
}

export function describe(f: Found, recheckPicture = false): CandidateDescriptor {
  // A region found inside a component's shadow root is hidden at its host (f.el) but
  // described from what was found (f.content).
  const el = f.content ?? f.el;
  const b = box(el);
  const shadow = el.shadowRoot;
  const imgs = el.matches('img') ? [el] : [...el.querySelectorAll('img'), ...(shadow ? shadow.querySelectorAll('img') : [])];
  const alts: string[] = [];
  for (const img of imgs) {
    const alt = (img.getAttribute('alt') ?? '').trim();
    if (alt && !alts.includes(alt)) alts.push(stripUrls(alt).slice(0, 60));
    if (alts.length >= 3) break;
  }
  const tokens = nameTokens(el, 6);
  if (tokens.length < 3 && el.firstElementChild) for (const t of nameTokens(el.firstElementChild, 3)) if (!tokens.includes(t)) tokens.push(t);
  // List items are presented as list items whatever seed found them; "why we looked" is not evidence.
  const kind = f.list ? (f.kind === 'odd-card' ? 'odd-card' : 'card') : f.kind === 'offsite' ? 'link-block' : f.kind;
  const heading = nearbyHeading(f.list ?? el);
  // A unit drawn by several components is read through their shadow roots (composed.ts).
  const deep = f.composed ? composedFacts(el) : null;
  const text = deep ? stripUrls(deep.text) : visibleText(el);
  const links = deep ? deep.links : linkInfo(el);
  const frame = frameInfo(el);
  const context = siblingContext(f, el, heading);
  const peers = peerInfo.get(el);
  const frameEl = el.matches('iframe') ? el : el.querySelector('iframe');
  const lab = deep && f.label ? { info: { text: f.label.text, strength: 'strong', source: 'own', where: 'inside' } as LabelInfo, el: null } : findLabel(f, el, b, f.list || kind === 'card' || kind === 'odd-card' ? heading : '');
  // The label as found, and the gate's view of it (gate.ts), before any rule drops it.
  const veto = lab.info && lab.el && el.contains(lab.el) ? labelVeto(lab.el, el, lab.info.text) : null;
  const gateLabel = lab.info ? { ...lab.info } : undefined;
  const gateUnit = (lab.el && pairedProduct(el, lab.el)) ?? el;
  const gateX = lab.info && !deep ? gateFeatures(gateUnit, lab.el && el.contains(lab.el) ? lab.el : null, lab.info, veto, f.labelUnit ? f.label?.el : null, recheckPicture) : undefined;
  // A disclosure word that is content (a table cell, prose, a heading, a kicker, initials…) or
  // that marks no placement is no label at all: the model must not see it either, since the
  // label is its strongest input (placement.ts; reviewer 3's B1).
  // Round 6: with a trained gate bundled, the gate decides whether the word is a disclosure for
  // this unit; the placement rules below are only its inputs. The vetoes stay as absolute guards.
  const ownLabel = lab.info?.strength === 'strong' && (lab.info.source === 'own' || lab.info.source === 'pseudo') && !!lab.el && el.contains(lab.el);
  const action = ownLabel && lab.info?.source === 'own' ? actionCard(el, lab.el!) : null;
  const gate = gateX ? gateScore(ownLabel ? ownMerits(lab.info!.text, gateX) : gateX) : undefined;
  // Round 7: a caption the slot draws on itself (::before "ADVERTISEMENT" on a slot-sized box
  // holding nothing but its creative's frame or picture, or still empty) is the slot's own
  // disclosure; the gate, trained on words beside units, is not asked.
  const selfCaption = !!lab.info && lab.info.strength === 'strong' && lab.info.source === 'pseudo' && !!lab.el && el.contains(lab.el) && slotCaptioned(lab.el, box(lab.el)) && b.w * b.h <= (text.length === 0 && links.total === links.offsite ? 2.5 : 1.25) * box(lab.el).w * box(lab.el).h;
  // Round 7: a disclosure with an ad-information control beside it ("Why this ad", "About our
  // ads", AdChoices, an aria name such as "View Sponsored information or leave advertisement
  // feedback") is the ad system's own label; the gate is not asked. Vetoes still apply.
  const adInfo = !selfCaption && !!lab.info && lab.info.strength === 'strong' && !!lab.el && el.contains(lab.el) && adInfoBeside(el, lab.el);
  // Round 9: a picture card whose every link leaves the site, with a strong word of its own on it,
  // is shaped like an advert besides carrying the word, so a slightly lower score is enough. Chips
  // in forums, glossaries and directories, and headlines in search results, carry no picture or
  // link back into the site.
  // A product card of a shop's list needs no score at all: the list settles it (shop.ts).
  const paidProduct = ownLabel && !veto && gate !== undefined && !links.offsite && links.total === 1 &&
    lab.info!.text === 'sponsored' && declaredProduct(el, lab.el!);
  const shopAd = paidProduct || ownLabel && !veto && gate !== undefined && shopDisclosure(el, lab.el!, lab.info!.text);
  // A separately linked clip must itself name the same product and say that it is
  // sponsored. The model scores the disclosure on the product it describes.
  // A banner separated from its directly preceding caption still has the
  // picture and destination of the original card. Discovery checked both
  // label vetoes on the parent and link. The same picture threshold applies.
  const splitBanner = gateX && gateExtras.get(gateX)?.splitBanner;
  const adCard = (ownLabel || splitBanner) && !veto && gate !== undefined && gate < GATE_MID_AT && (
    shopAd || (gate >= CARD_AT && (gateUnit !== el || (
      links.total > 0 && links.offsite === links.total && !holdsSeveralItems(el) &&
      (largePicture(el) || (links.total === 1 && !!lab.el && paidResult(el, lab.el)))
    )))
  );
  // Preserve a corroborated disclosure for the classifier. The low gate score
  // still requires the model to say ad, and the absolute exclusions below apply.
  const corroborated = gate !== undefined && gate < GATE_MID_AT && !veto && !adCard && !!lab.info && !!lab.el &&
    (action === 'offer' ||
     (links.total > 0 && links.total <= 2 && links.offsite === links.total && !holdsSeveralItems(el) &&
      paidPlacement(el, lab.el, lab.info, text, peers?.peers ?? 0)) ||
     (ownLabel && !links.offsite && links.total === 1 && gate >= CARD_AT &&
      (gateExtras.get(gateX!)?.fieldDistinct ?? 0) < 2 && (paidArticle(el, lab.el, lab.info.text) || checkoutStripBadge(el, lab.el))) ||
     (ownLabel && !links.offsite && links.total <= 1 && (gateExtras.get(gateX!)?.fieldDistinct ?? 0) < 2 &&
      retailOffer(el, lab.el, lab.info.text)) ||
     (ownLabel && !links.offsite && links.total >= 4 && lab.info.text === 'sponsored' && sponsoredRange(el, lab.el)));
  // Why a label found was dropped (diagnostics: the debug dump shows it).
  let labelDrop: string | undefined;
  if (lab.info && veto) labelDrop = `veto: ${veto}`;
  else if (lab.info && gateX && gate !== undefined && !selfCaption && !adInfo) {
    const distinct = gateExtras.get(gateX)?.fieldDistinct ?? 0;
    // A product price and a checkout button establish that this is a shop.
    // They cannot turn a varying catalogue field into a paid placement.
    // A unique value is commonplace for a creator, medium or edition.
    const field = fieldValue(gateX, distinct) || (ownLabel && !links.offsite && catalogueField(el, lab.el!, distinct));
    if (field && !paidProduct && !(shopAd && !links.offsite && lab.info.text === 'sponsored' && declaredRetailBadge(el, lab.el!))) labelDrop = 'field value';
    else if (gate < GATE_MID_AT && !adCard && !corroborated) labelDrop = 'gate';
    else if (titleWord(gateX)) labelDrop = 'title word';
    else if (nativeWord(lab.info.text, document.documentElement.lang || '')) labelDrop = 'native word';
    else if (polysemousNotSlot(lab.info.text, gateX)) labelDrop = 'polysemous';
    else if (bareWordNoEvidence(lab.info.text, gateX)) labelDrop = 'bare word, no third party';
    else if (lab.el && el.contains(lab.el) && chipRow(lab.el, el)) labelDrop = 'chip row';
  }
  if (labelDrop) {
    lab.info = null;
    lab.el = null;
  }
  // A label inside an ad slot belongs to the slot, not to a region that also holds the site's
  // own stories (a section, a story row, a list item around the slot; B1b).
  if (lab.info?.strength === 'strong' && lab.el && el.contains(lab.el) && fitUnit(el, lab.el) !== el) {
    labelDrop = 'unit holds the site’s stories';
    lab.info = null;
    lab.el = null;
  }
  const placement = deep ? (links.offsite ? 'offsite' : undefined) : lab.info?.strength === 'strong' ?
    (labelPlacement(el, lab.el && el.contains(lab.el) ? lab.el : null, action === 'offer') ?? (gate !== undefined ? 'gate' : undefined)) : undefined;
  if (lab.info?.strength === 'strong' && !placement) {
    labelDrop = 'no placement';
    lab.info = null;
    lab.el = null;
  }
  // A strong aria-label on the region itself ("Sponsored post" on a feed card) is the card's
  // own disclosure, as long as the region is an item and not a section of several.
  const ownAria = !!lab.info && lab.info.strength === 'strong' && lab.info.source === 'aria' && lab.el === el && !holdsSeveralItems(el);
  const owned = !!deep || ownAria || (!!lab.info && lab.info.strength === 'strong' && (lab.info.source === 'own' || lab.info.source === 'pseudo' || lab.info.source === 'aria') && !!lab.el && el.contains(lab.el) && ownsLabel(el, lab.el));
  // A second seed (slot name, list or destination) can reach the same
  // card after the gate has dropped its label. Keep the whole mixed unit
  // even on that path, including when a bookmark is reassigned in place.
  const mixedAction = action === 'mixed' || (action === 'offer' && (!owned || gate === undefined));
  const facts: RegionFacts = {
    adSize: !!(gateX && gateExtras.get(gateX)?.displaySlot) || isAdShaped(b) || (!!frameEl && isAdShaped(box(frameEl))),
    adName: hasAdName(el, el.parentElement, frameEl, el.firstElementChild),
    inArticle: inArticleFlow(el),
    linkList: !owned && isLinkList(el),
    dialog: isDialogLike(el, f.fixed),
    form: !!el.querySelector('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([readonly]):not([disabled]), textarea:not([readonly]), select'),
    player: el.matches('video, audio') || !!el.querySelector('video, audio'),
    playerInAd: owned && !!lab.el && playerIsPartOfUnit(el, lab.el),
    offsiteHosts: links.distinct,
    siteTargets: links.siteTargets,
    textLen: text.length,
    frameShare: frameEl ? Math.min(1, box(frameEl).h / Math.max(1, b.h)) : 1,
    labelUnit: owned,
    ...(labelDrop ? { labelDrop } : {}),
    placement,
    groupHeading: groupHeading(el),
    ...(!lab.info && !frameEl && amongLogos(el) ? { logos: true } : {}),
    ...(!frameEl && !gateLabel && !lab.info && !links.total && !imgs.length && text.length < 3 && !hasAdName(el, el.parentElement, el.firstElementChild) && getComputedStyle(el).position === 'absolute' ? { placedBlank: true } : {}),
    ...(mixedAction || (frameEl && !f.labelUnit && slotAndSite(el)) ||
        (!frameEl && lab.el && reservedSlotAndSite(el, lab.el)) ? { slotAndSite: true } : {}),
    ...(!lab.info && !frameEl && links.total > 0 && namesThisSite(el) ? { ownStory: true } : {}),
    ...(lab.info && !frameEl && links.total >= 2 && imgs.length >= 2 && namesThisSite(el, true) ? { mixedStories: true } : {}),
    ...(!frameEl && !links.offsite && /^sponsored$/i.test(gateLabel?.text ?? '') && sponsorshipAppeal(el) ? { sponsorshipAppeal: true } : {}),
    gateLabel,
    gateX,
    gate,
    gateMid: gate !== undefined && gate < GATE_AD_AT && !!lab.info && !adInfo && !adCard,
    labelContainer: !owned && !!lab.el && lab.info?.strength === 'strong' && (holdsLabelledItem(el, lab.el) || holdsLabelBlock(el, lab.el) || inLargerSection(el, lab.el) || storySection(el, lab.el) || captionsBelow(el, lab.el)),
  };
  if (action === 'offer' && !mixedAction && el.parentElement) offerLists.set(facts, el.parentElement);
  // Use the same visible creative that gateFeatures measured. The text
  // baseline of an inline anchor can be hundreds of pixels below its top.
  const extent = splitBanner && imgs.length === 1 ? box(imgs[0]!) : b;
  const description: CandidateDescriptor = {
    kind,
    tag: el.tagName.toLowerCase(),
    w: Math.round(extent.w),
    h: Math.round(extent.h),
    pos: coarsePos(extent, f.fixed),
    fixed: f.fixed,
    text: text.slice(0, MAX_TEXT + 40),
    label: lab.info,
    links: { total: links.total, offsite: links.offsite, hosts: links.hosts },
    frame,
    images: deep ? deep.images : imgs.length + el.querySelectorAll('picture:not(:has(img)), canvas').length,
    alts,
    tokens: tokens.slice(0, 6),
    context,
    peersLabelled: peers?.labelled,
    peersOffsite: peers?.offsite,
    peers: peers?.peers,
    facts,
  };
  // Represent the verified child disclosure identically for discovery,
  // classification and the signature recheck when the verdict arrives.
  if (disclosedFrameOffer(description)) {
    description.label = { text: 'advertisement', strength: 'strong', source: 'own', where: 'inside' };
  }
  return description;
}

const plain = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');
let siteNames: { host: string; names: Set<string> } | undefined;
/** The page's site as its own pages name it: the first part of its domain, and og:site_name. */
function ownNames(): Set<string> {
  if (siteNames?.host === location.hostname) return siteNames.names;
  const names = new Set<string>();
  const host = plain(siteKey(location.hostname).split('.')[0] ?? '');
  const og = plain(document.querySelector('meta[property="og:site_name"]')?.getAttribute('content') ?? '');
  for (const n of [host, og]) if (n.length >= 3) names.add(n);
  siteNames = { host: location.hostname, names };
  return names;
}
/**
 * Does a short line of this card, apart from its headline, name the page's own site? Paid
 * widgets mix the site's own stories among the adverts and send both through a tracker, so the
 * link does not tell them apart; the source line does (an advert names its advertiser there).
 */
function namesThisSite(el: Element, widget = false): boolean {
  const names = ownNames();
  if (!names.size || (el.textContent ?? '').length > (widget ? 5000 : 600)) return false;
  for (const e of el.querySelectorAll('span, div, p, small, cite, a, b, em')) {
    if (e.childElementCount) continue;
    const t = (e.textContent ?? '').trim();
    if (t.length >= 3 && t.length <= 40 && names.has(plain(t)) && (!widget || e.closest('a[href]'))) return true;
  }
  return false;
}
