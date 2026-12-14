/**
 * Content script entry. Idle until told to run (manual) or until load (auto).
 *
 * Keeps DOM references local: the service worker only ever sees descriptors and
 * message-local ids ("c1", "c2"…), and answers with a verdict per id. Every region is
 * judged on its own (one model request each), so verdicts don't depend on which regions
 * shared a message. Hiding needs the model's verdict AND independent structural evidence
 * (src/shared/policy.ts).
 */
import { lostDeclaration } from './shop.ts';
import { correctionText, pickedText, plainWhy } from '../shared/itemText.ts';
import { signature, verdictCacheKey } from '../shared/descriptor.ts';
import { adTitledFrame, decide, disclosedFrameOffer, forbidden, ownsDisclosure, precheck, sponsoredRail, type Decision } from '../shared/policy.ts';
import type {
  BackendErrorCode,
  CandidateDescriptor,
  CandidateIn,
  ContentToSw,
  FrameReport,
  FrameSelf,
  HelloResponse,
  JudgeResponse,
  Judgement,
  SwToContent,
} from '../shared/types.ts';
import { describe, disclosedBanner, frameInfo, frameSelves, isActionCard, lostOfferContext } from './describe.ts';
import { GATE_AD_AT } from './gateModel.ts';
import { rowCopy, onlyClipping, type RowCopy } from './clipped.ts';
import { FrameRelay, FRAME_SETTLED_MS } from './frameSelf.ts';
import { labelPlacement, labelVeto } from './placement.ts';
import { isPictureStrip, isPlayerShell, playerKey, watchPlayerFrame } from './caption.ts';
import { Fixes } from './repair.ts';
import { discover, type Found } from './discover.ts';
import { box, type Box, frameDue, isOwnUi, isStop, protectedReason, viewport, viewportDistance, yieldToMain } from './dom.ts';
import { Overlay, type Mark } from './overlay.ts';
import { elementPath, elementShape, findPicked, installPickerGate, Picker, tooBig, type PickInfo } from './picker.ts';
import { isAllOf, popupUnitFor, type PopupUnit } from './popupUnit.ts';
import { HiddenUnit, onlyEarly, type PopupInteraction } from './popupHide.ts';
import { checkPage, isProbing, twoFrames } from './usable.ts';
import { matchesKeep, RULE_TTL_DAYS } from '../shared/userRules.ts';
import { sameSite } from '../shared/patterns.ts';
import { smallFrame } from './frameSize.ts';
import { bareLabel, mayBeStrongLabel, setPageLanguage } from '../shared/labels.ts';
import { Toast } from './toast.ts';
import { composedContains, composedParent } from './composed.ts';
import { isEmptySlot } from './emptySlot.ts';
import { addsControl, adjacentCaption, advertPart, linkAfterCaption, offerHeadline, picturePart, siteAddition, siteBeside, siteControl } from './furniture.ts';

declare const __BUILD_ID__: string;
/** True in a build that carries the reader model (scripts/build.mjs). */
declare const __READER__: boolean;
/** No scroll for this long: the scroll rests, and held spaces that left the window may close. */
const SCROLL_REST_MS = 200;
const MAX_WATCHED_SHADOWS = 2000;
/** A scroll this soon after an in-page navigation is the site's router restoring its place. */
const ROUTER_SCROLL_MS = 1500;
const INITIAL_LAYOUT_MS = 1500;
/** How far under the gate's cut a label may score and still go with its look-alike siblings. */
const LIFT_MARGIN = 0.08;
const BUILD = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

declare global {
  interface Window {
    __winnowLoaded?: string | boolean;
  }
}

const STATE_ATTR = 'data-winnow';

/** A neighbouring site action can split a labelled picture out of its
 * wrapper on one visit and be absent on the next. Honour a correction at
 * either boundary, but never extend it sideways to another offer. */
function correctedPictureOrSlot(rules: HelloResponse['userRules'], el: Element, sig: string, shape: string): boolean {
  if (!rules?.keep.length) return false;
  if (matchesKeep(rules, sig, shape, () => elementPath(el))) return true;
  const image = el.matches('img') ? el : el.querySelector('img');
  if (!image?.closest('a[href]')) return false;
  let part: Element | null = image;
  for (let depth = 0; part && depth < 5; depth++, part = part.parentElement) {
    if (part === document.body || part === document.documentElement) break;
    if (part === el) continue;
    const related = part;
    const tag = related.localName + '|';
    if (!rules.keep.some(k => k.path && k.shape.startsWith(tag))) continue;
    if (!matchesKeep(rules, '', elementShape(related), () => elementPath(related))) continue;
    // Only inspect a larger subtree once a stored path has matched.
    const outer = related.contains(el) ? related : el;
    return outer.querySelectorAll('img').length === 1 && outer.querySelectorAll('a[href]').length <= 1 &&
      !outer.querySelector('iframe,video,object,embed');
  }
  return false;
}
/** "Hide this" rules last this long (shared/userRules.ts), and the notices say so (F16). */
const RULE_DAYS = RULE_TTL_DAYS;
const SKIP_DIMMED = 'One of your “Hide this” rules would make this page hard to use, so it was not applied. Winnow checks it on every visit and tells you only this once.';
const checkInteraction = (reason: PopupInteraction) => reason === 'edit'
  ? 'Check your changes before continuing.'
  : 'Check whether your last action worked before trying again.';
const SKIP_TOO_BIG = 'One of your “Hide this” rules for this site would hide most of the page, so it was not applied. Winnow checks it on every visit and tells you only this once.';
const SKIP_PLAYER = 'The video player changed. Winnow left it visible so you can use the page.';
const SKIP_STRIP = 'The banner changed. Winnow left it visible so you can use the page.';
const SKIP_CHANGED = 'The item matched by your “Hide this” rule is no longer in a pop-up, so the rule was not applied. Winnow will check again on your next visit.';

/** A group whose every item Winnow hid: its heading and wrapper go too (reveal brings them back). */
const GROUP_ATTR = 'data-winnow-group';
/** Undos of one hide (marker removed, element forced visible) before Winnow lets the page win. */
const MAX_TAMPER = 5;
/**
 * With the live budget full, how many screens below the viewport a scroll rescan looks (and how far
 * a kept region may be before it gives its place back). Round 7: 4, was 3; on a feed of tall cards
 * a fast scroll reached an advert before the rescan that found it.
 */
const LIMITED_REACH = 4;
/** In limited mode a rescan also covers this much travel ahead at the current scroll speed. */
const SCROLL_LEAD_MS = 1500;
/** How long out-of-view collapses wait to be written together. */
const COLLAPSE_BATCH_MS = 300;
/** Regions stay tracked (hidden ones included) up to this many times the live budget. */
const HIDDEN_CAP = 2;

/** A separately captioned picture link has its own correction boundary.
 * A shared heading or a recommendation with linked copy is still a widget. */
function reviewPicture({ el, desc }: Region): boolean {
  if (desc?.images !== 1 || desc.links.total !== 1 || desc.frame ||
      (desc.label ?? desc.facts?.gateLabel)?.source !== 'own') return false;
  const link = el.querySelector('a[href]');
  return !!link?.querySelector('img') && !link.textContent?.trim();
}

/** The first words of a region, so each chip has its own accessible name ("Corvo – Shop the range"). */
function itemName(r: Region): string {
  // The first source with real words: a close button's "×" or a bare caption names nothing.
  const sources = [r.desc?.text, r.desc?.frame?.title, r.desc?.frame?.host, r.desc?.links?.hosts?.[0], r.desc?.label?.text].map((x) => (x ?? '').replace(/\s+/g, ' ').trim());
  const t = sources.find((x) => (x.match(/[\p{L}\p{N}]/gu) ?? []).length >= 2) ?? '';
  const words = t.split(' ').slice(0, 7).join(' ');
  return words.length > 60 ? `${words.slice(0, 57)}…` : words || 'unnamed item';
}

/**
 * Every chip needs its own accessible name: two "Advertisement" slots are told apart by their
 * size, then by their order down the page ("Advertisement, 300 × 250, 2 of 2").
 */
function uniqueNames(marks: Mark[]): void {
  const count = (k: (m: Mark) => string) => {
    const c = new Map<string, number>();
    for (const m of marks) c.set(k(m), (c.get(k(m)) ?? 0) + 1);
    return c;
  };
  const byName = count((m) => m.name ?? '');
  for (const m of marks) {
    if ((byName.get(m.name ?? '') ?? 0) < 2) continue;
    const b = m.el.getBoundingClientRect();
    m.name = `${m.name}, ${Math.round(b.width)} × ${Math.round(b.height)}`;
  }
  const still = count((m) => m.name ?? '');
  const seen = new Map<string, number>();
  // Cards on a row tie on top, and their chips may move to avoid a link.
  // Number by the cards' own document order, independent of discovery time.
  marks.sort((a, b) => {
    const pos = a.el.compareDocumentPosition(b.el);
    if (pos & Node.DOCUMENT_POSITION_DISCONNECTED) return 0;
    return pos & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : pos & Node.DOCUMENT_POSITION_PRECEDING ? 1 : 0;
  });
  for (const m of marks) {
    const n = still.get(m.name ?? '') ?? 0;
    if (n < 2) continue;
    const i = (seen.get(m.name ?? '') ?? 0) + 1;
    seen.set(m.name ?? '', i);
    m.name = `${m.name}, ${i} of ${n}`;
  }
}

/**
 * A wrapper whose remaining visible content (its hidden items aside) is at most a short heading:
 * no picture, frame, video or form field, at most one link, under 80 characters of text, and
 * not a page-level block.
 */
function emptiedGroup(a: Element): boolean {
  if (a === document.body || a === document.documentElement || isStop(a) || a.matches('main, article, [role=main], header, footer, nav')) return false;
  if (!a.querySelector('[data-winnow="hide"]')) return false;
  const b = a.getBoundingClientRect();
  if (b.height > 160 || b.width < 1) return false;
  const text = ((a as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim();
  if (text.length > 80) return false;
  const shown = (e: Element) => !e.closest('[data-winnow="hide"]') && (e as HTMLElement).getClientRects().length > 0;
  for (const m of a.querySelectorAll('img, picture, video, iframe, canvas, input, select, textarea, svg[width]')) {
    if (!shown(m)) continue;
    const r = m.getBoundingClientRect();
    if (r.width * r.height > 900) return false; // a logo-sized icon in the heading is fine
  }
  let links = 0;
  for (const l of a.querySelectorAll('a[href]')) if (shown(l) && ++links > 1) return false;
  const gone = [...a.querySelectorAll('[data-winnow="hide"]')];
  if (!siteBeside(a, gone)) return true;
  // Words that do not name the advert: only the title of a row of two or more items that all
  // went ("Recommended for you"), standing above them. Beside one advert they are the site's
  // ("Follow us", a topic link, a page note).
  return links === 0 && gone.length >= 2 && !a.querySelector('button, [role=button]') && titleAbove(a, gone);
}

/** One short, plain heading immediately before a paid row. */
function rowHeadingOnly(parent: Element, row: Element): boolean {
  const h = row.previousElementSibling;
  if (!h || !h.matches('h1,h2,h3,h4,h5,h6,[role=heading]') || h.querySelector('a, button, input, iframe, img, [role]')) return false;
  return (h.textContent ?? '').trim().length <= 80 && !siteBeside(parent, [row, h]);
}

/** A slider may keep its own play and pause icons next to its tiles.
 * Only include the paired, unlinked controls of a fully sponsored reel.
 * Everything else in the wrapper still goes through the neighbour check. */
function paidSliderSurround(parent: Element, row: Element): boolean {
  const links = row.querySelectorAll('a[href]');
  if (links.length < 2 || row.querySelector('a[href]:not([rel~="sponsored" i])')) return false;
  const inside = [row];
  for (const item of parent.children) {
    if (item === row || item.shadowRoot || item.localName.includes('-')) continue;
    if (item.matches('[role], [tabindex], [onclick], [aria-label], [aria-controls], [aria-labelledby], a, button')) continue;
    const title = item.querySelector('[role=heading], h1, h2, h3, h4, h5, h6');
    if (item === row.previousElementSibling && title && !title.childElementCount &&
        /^(?:you may (?:also )?like|from our partners|around the web)$/i.test(title.textContent?.trim() ?? '') &&
        !siteBeside(item, [title])) {
      inside.push(item);
      continue;
    }
    if (item.childElementCount !== 2 || item.textContent?.trim() ||
        !item.querySelector(':scope > [role=button] > svg[aria-label="play" i]') ||
        !item.querySelector(':scope > [role=button] > svg[aria-label="pause" i]')) continue;
    if ([...item.children].every(c => c.matches('span[role=button], div[role=button]') && !c.shadowRoot &&
        c.childElementCount === 1 && !c.matches('[title], [aria-label], [aria-labelledby], [aria-controls], [aria-haspopup], [aria-pressed]') &&
        !c.querySelector('a, [role], [tabindex], [onclick], foreignObject'))) inside.push(item);
  }
  return inside.length > 1 && !siteBeside(parent, inside);
}

/** Nothing left to see or use in `el`. */
function nothingIn(el: Element, d: CandidateDescriptor): boolean {
  return !d.text && !d.links.total && !d.frame && !el.shadowRoot && !/^(IFRAME|IMG|VIDEO|CANVAS|OBJECT|EMBED)$/.test(el.tagName) && !el.querySelector('img, picture, video, audio, iframe, canvas, svg, object, embed, input, button, select, textarea, a[href]');
}

// A site can repurpose an existing button or link without changing text,
// children or dimensions. Watch only attributes that affect that decision.
const CONTENT_MUTATIONS: MutationObserverInit = {
  childList: true, subtree: true, characterData: true,
  attributeFilter: ['href', 'title', 'role', 'tabindex', 'aria-label', 'aria-labelledby', 'aria-haspopup', 'aria-controls', 'aria-expanded',
    'form', 'formaction', 'popovertarget', 'commandfor'],
};

/** What a region holds, read without layout: equal means nothing in it needs another look. */
function rawContent(el: Element): string {
  // A newly inserted component or empty switch may have no light-DOM text.
  const parts = [el.textContent ?? '', String(el.getElementsByTagName('*').length)];
  for (const x of el.querySelectorAll('a[href], iframe, img')) parts.push(x.tagName, x.getAttribute('href') ?? x.getAttribute('src') ?? '', x.getAttribute('title') ?? x.getAttribute('alt') ?? '');
  for (const c of el.querySelectorAll('button, [role], [tabindex], summary, input, select, textarea')) parts.push(c.tagName, c.getAttribute('aria-label') ?? '');
  return parts.join('\n');
}

/** Is everything `a` still shows one short line of text above the first hidden item? */
function titleAbove(a: Element, gone: Element[]): boolean {
  // A component's content is invisible to the text walk. A control's only
  // words may be a single glyph above the row, in the position of a title.
  const visible = document.createTreeWalker(a, NodeFilter.SHOW_ELEMENT, {
    acceptNode: (el) => (el as Element).getAttribute(STATE_ATTR) === 'hide' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  for (let n = visible.nextNode(); n; n = visible.nextNode()) if (siteControl(n as Element)) return false;
  const w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
  let holder: Element | null = null;
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const p = n.parentElement;
    if (!p || !(n as Text).data.trim() || p.closest('script, style, noscript, template') || p.closest('[data-winnow="hide"]') || !p.getClientRects().length) continue;
    if (holder && !holder.contains(p) && !p.contains(holder)) return false;
    holder ??= p;
  }
  return !!holder && gone.every((g) => !!(holder!.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING));
}

/**
 * Round 7 (tester, Dia: hidden adverts left holes): a wrapper that, with Winnow's hides taken
 * out, shows nothing at all — no words beyond a short label row ("Advertisement"), no picture,
 * frame or control, no link — but still takes space (a reserved min-height, padding, a fixed
 * height kept against layout shift). Any height. It is not taken out when it is a track of a
 * row (a flex row, or a grid with more than one column): removing a track would move its
 * neighbours sideways; the climb stops there.
 */
function emptyWrapper(a: Element): boolean {
  if (a === document.body || a === document.documentElement || isStop(a) || a.matches('main, article, [role=main], header, footer, nav, body > *')) return false;
  if (!a.querySelector('[data-winnow="hide"]')) return false;
  const p = a.parentElement;
  if (p) {
    const ps = getComputedStyle(p);
    if ((ps.display.endsWith('flex') && !ps.flexDirection.startsWith('column')) || (ps.display.endsWith('grid') && ps.gridTemplateColumns.trim().split(/\s+/).length > 1)) return false;
  }
  const text = ((a as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim();
  if (text.length > 30) return false;
  const shown = (e: Element) => !e.closest('[data-winnow="hide"]') && (e as HTMLElement).getClientRects().length > 0;
  for (const m of a.querySelectorAll('img, picture, video, iframe, canvas, input, select, textarea, button, svg[width]')) {
    if (!shown(m)) continue;
    const r = m.getBoundingClientRect();
    if (r.width * r.height > 900) return false;
  }
  for (const l of a.querySelectorAll('a[href]')) if (shown(l) && ((l as HTMLElement).innerText ?? '').trim()) return false;
  return !siteBeside(a, [...a.querySelectorAll('[data-winnow="hide"]')]);
}

// A paint timing entry can arrive a task or two after text has already
// been drawn. Once the first rendering opportunity with a body has passed,
// protect familiar reading layouts even while that entry is absent.
let firstLayout: number | undefined;
function noteLayout(): void {
  if (firstLayout === undefined) firstLayout = performance.now();
}

/** During initial layout only reserve large pictures. Once reading has
 * settled, even a narrow centred picture moves the full column below it.
 * Treat it like a late frame until the reader scrolls past. */
function paintedStoryPicture(el: Element, d: CandidateDescriptor | undefined, b: Box, belowFold?: Set<Element>): boolean {
  if (!d?.label || d.frame || d.images !== 1 || !d.links.offsite || b.h < 48) return false;
  const start = firstLayout ?? performance.getEntriesByName('first-contentful-paint', 'paint')[0]?.startTime;
  if (start === undefined) return false;
  if (performance.now() - start < INITIAL_LAYOUT_MS && (b.h < innerHeight * 0.15 || b.w < innerWidth / 3)) return false;
  // A short article may already be on screen before the startup period
  // ends. Height relative to the viewport doesn't establish first paint.
  return movesReadingText(el, b, !!performance.getEntriesByName('first-contentful-paint', 'paint').length ||
    performance.now() - start >= INITIAL_LAYOUT_MS, belowFold);
}

// Check the start of the visible flow below the placement. A rail can
// precede the reading column and a media panel can precede its heading.
// Bound the entire walk, including branches that don't contain an article.
function readingBlockBelow(start: Element | null, bottom: number, belowFold?: Set<Element>): boolean {
  if (!start) return false;
  // Split layouts can have a readable text column much narrower than
  // the whole viewport. Use the column's content to distinguish a story
  // from a short sidebar label at these widths.
  const columnWidth = Math.min(480, innerWidth / 3);
  const pending = [start];
  for (let count = 0; pending.length && count < 8; count++) {
    const node = pending.pop()!;
    if (belowFold?.has(node)) continue;
    const r = box(node);
    if (r.h && r.y >= innerHeight) {
      belowFold?.add(node);
      continue;
    }
    if (r.h && r.y < bottom - 1) continue;
    const wide = r.w >= columnWidth || (r.w >= 240 && r.h >= 48);
    if (wide && r.h && node.matches('p,h1,h2,h3,h4,h5,h6,[role=heading],[role=paragraph]')) return true;
    if (wide && r.h >= innerHeight * .25 && node.matches('article,main,[role=main],[role=article]')) return true;
    // A narrow sibling can run the full height of a row. For a wide
    // block, only look beyond it when there is still room on screen.
    if (node.nextElementSibling && (!r.h || !wide || r.y + r.h < innerHeight)) {
      pending.push(node.nextElementSibling);
    }
    // A quotation or table can contain the same paragraphs as an article.
    // Follow the rendered column through any ordinary wrapper, keeping
    // the same total walk budget. Don't inspect form or navigation text.
    if (!wide || !r.h || node.matches('nav,[role=navigation],a,button,select,textarea,svg,video,canvas')) continue;
    // Some publishers render each paragraph as plain block text. Bound
    // the sample to direct text so a hidden subtree can't stand in for it.
    for (let n = node.firstChild, i = 0; n && i < 3; n = n.nextSibling, i++) {
      if (n.nodeType === Node.TEXT_NODE && (n as Text).substringData(0, 120).trim().length >= 48) return true;
    }
    const first = node.shadowRoot?.firstElementChild ?? node.firstElementChild;
    if (first) pending.push(first);
  }
  // A toolbar or byline split over many elements can exhaust the walk.
  // Sample the rendered column instead of continuing down the DOM. Only
  // reserve space for visible reading content below the placement.
  if (pending.length && bottom < innerHeight && start.parentElement) {
    const col = box(start.parentElement);
    const x = (Math.max(0, col.x) + Math.min(innerWidth, col.x + col.w)) / 2;
    for (const fraction of [0.8, 0.5]) {
      const target = document.elementFromPoint(x, bottom + (innerHeight - bottom) * fraction);
      const text = target?.closest('p,h1,h2,h3,h4,h5,h6,[role=heading],article,[role=article]');
      if (!text || !start.parentElement.contains(text)) continue;
      const rect = box(text);
      if (rect.w >= columnWidth && rect.y >= bottom - 1 && rect.y < innerHeight) return true;
    }
  }
  return false;
}

// Read the flow around the placement, including wrappers shared with a
// weather or sharing control. Only the placement itself may be hidden.
// Even a short horizontal banner can shift more than one paragraph when
// two frames finish together. A late replacement can also move a short
// article that fits the viewport. Preserve its position after layout.
function movesReadingText(el: Element, b: Box, settled = false, belowFold?: Set<Element>): boolean {
  if (!settled && (document.scrollingElement?.scrollHeight ?? 0) <= innerHeight) return false;
  for (let n: Element | null = el, i = 0; n && i < 5; n = n.parentElement, i++) {
    if (readingBlockBelow(n.nextElementSibling, b.y + b.h, belowFold)) return true;
    if (n.matches('article,main,li,aside,[role=listitem]')) break;
  }
  return false;
}

// A single replacement in a small feed can be rediscovered before the
// next paint. Retain normal time slicing for larger or unbounded trees.
function compactReplacement(root: Element, collapsed?: ReadonlySet<Element>): boolean {
  if (collapsed?.size !== 1 || root.shadowRoot) return false;
  const [card] = collapsed;
  if (card?.parentElement !== root) return false;
  const children = root.getElementsByTagName('*');
  if (children.item(63)) return false;
  for (const el of children) if (el.shadowRoot) return false;
  return true;
}

/** Collapse a late frame only in an independent fixed-width rail.
 * A resolved width alone is insufficient:
 * an auto track can be exactly as wide as the picture it contains. */
function canCloseRail(slot: Element, firstPaint: number): boolean {
  const rail = slot.closest('aside');
  const grid = rail?.parentElement;
  const story = grid?.firstElementChild;
  if (!rail || !grid || !story || !story.matches('main,article') ||
      grid.childElementCount !== 2 || grid.lastElementChild !== rail || scrollY !== 0) return false;
  const style = getComputedStyle(grid);
  if (style.display !== 'grid' || style.direction !== 'ltr' || style.writingMode !== 'horizontal-tb' ||
      !/^\S+px \S+px$/.test(style.gridTemplateColumns) || !/^[\d.]+px$/.test(style.gridTemplateRows)) return false;
  const columns = String(grid.computedStyleMap?.().get('grid-template-columns'));
  if (!/ [\d.]+px$/.test(columns)) return false;
  const a = story.getBoundingClientRect();
  const b = rail.getBoundingClientRect();
  if (a.right > b.left || Math.abs(a.top - b.top) > 1 || b.width < 1 || a.width < b.width ||
      !['normal', 'start', 'stretch'].includes(style.alignItems) ||
      !['auto', 'start', 'stretch'].includes(getComputedStyle(story).alignSelf)) return false;
  // A terminal slot in normal block flow has no following rail content
  // to move. Require actual story content below the viewport, since the
  // height of the stretched grid item alone can come from the advert.
  if (rail.lastElementChild === slot && rail.childElementCount > 1 &&
      !rail.matches(':hover,:focus-within') && getComputedStyle(rail).display === 'block' &&
      ['normal', 'start'].includes(getComputedStyle(rail).alignContent) &&
      ['none', 'normal'].includes(getComputedStyle(rail, '::after').content) &&
      ![...rail.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) &&
      (story.lastElementChild?.getBoundingClientRect().bottom ?? 0) > innerHeight) return true;
  // The first response in a narrow sidebar can arrive after the initial
  // layout window. Only close a small gap if the request began at first
  // layout, the article itself fills the row, and the rail is idle.
  if (rail.firstElementChild === slot && rail.childElementCount > 1 &&
      b.width <= innerWidth / 4 && !rail.matches(':hover,:focus-within')) {
    // A frame delivered during startup may still be waiting for its child
    // report. Allow one observation interval after delivery. A slow server,
    // a late insertion or an old creative changing later cannot extend it.
    if (!startupResponse(slot, firstPaint, 2 * INITIAL_LAYOUT_MS)) return false;
    const content = story.lastElementChild?.getBoundingClientRect();
    // Bound displacement even if the whole rail moves. At laptop
    // widths a short frame can still fit within that budget. Do not
    // combine it with another collapse in the same column.
    const height = slot.getBoundingClientRect().height;
    const prior = railMoves.get(rail);
    if (!content || content.bottom < b.bottom - 1 || content.bottom < innerHeight ||
        height > innerHeight * 0.4 || b.width / innerWidth * height / Math.max(innerWidth, innerHeight) > 0.055 ||
        (prior && performance.now() - prior.at < 1000)) return false;
    return true;
  }
  for (let node = slot; node !== rail;) {
    const parent = node.parentElement;
    if (!parent || parent.childElementCount !== 1 || parent.shadowRoot ||
        [...parent.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())) return false;
    node = parent;
  }
  // A following paragraph or footer must not jump up when the rail
  // determines the row's height. In a terminal grid there is no such item.
  if (grid.parentElement !== document.body || getComputedStyle(document.body).display !== 'block') return false;
  for (let n = grid.nextSibling; n; n = n.nextSibling) {
    if (n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) return false;
    if (n instanceof Element && n.getClientRects().length && getComputedStyle(n).position !== 'fixed') return false;
  }
  return true;
}

// A frame can be the only content of a fixed ad bar. Leaving a held
// spacer there would cover the article even after scrolling. Keep the
// frame's own boundary. Only the normal empty-wrapper pass may grow it.
function fixedFrameBar(slot: Element): boolean {
  const bar = slot.parentElement;
  return !!bar && bar.childElementCount <= 3 && !bar.shadowRoot &&
    getComputedStyle(bar).position === 'fixed' && box(bar).h <= box(slot).h + 60 &&
    !siteBeside(bar, [slot]);
}

function startupResponse(slot: Element, firstPaint: number, windowMs: number): boolean {
  const frame = slot.querySelector('iframe[src]');
  if (!(frame instanceof HTMLIFrameElement)) return false;
  const loads = performance.getEntriesByName(frame.src, 'resource') as PerformanceResourceTiming[];
  const [load] = loads;
  const deadline = firstPaint + windowMs;
  return loads.length === 1 && load?.initiatorType === 'iframe' && load.startTime <= firstPaint &&
    load.responseEnd < deadline && performance.now() < Math.max(deadline, load.responseEnd + FRAME_SETTLED_MS);
}

// During startup a masthead placement precedes the whole story rather
// than interrupting it. Apply the ordinary area limit to this initial
// request only. A later insertion or a focused story keeps its place.
function initialMastheadSlot(slot: Element, firstPaint: number): boolean {
  if (scrollY !== 0 || slot.parentElement !== document.body ||
      !slot.previousElementSibling?.matches('header,nav,[role=banner],[role=navigation]')) return false;
  const row = slot.nextElementSibling;
  return !!row && (row.matches('main,[role=main]') || !!row.firstElementChild?.matches('main,[role=main]')) &&
    !row.matches(':focus-within,:hover') && startupResponse(slot, firstPaint, INITIAL_LAYOUT_MS);
}

// Two separate decisions in a single batch can move the same column
// twice before either write reaches the screen. Keep a short-lived sum
// per rail. Include only settled decisions that will close a visible slot.
const railMoves = new WeakMap<Element, { height: number; at: number }>();

/** On the first screen, estimate how much of the viewport closing the
 * slot could displace. Use the column width, since even a narrow frame
 * can push a full article down. This is a risk estimate, not measured CLS. */
function deferFrameCollapse(slot: Element, closing: boolean): boolean {
  const paint = performance.getEntriesByName('first-contentful-paint', 'paint')[0];
  const start = paint?.startTime ?? firstLayout;
  if (start === undefined) return false;
  const settled = performance.now() - start >= INITIAL_LAYOUT_MS;
  const masthead = initialMastheadSlot(slot, start);
  if (settled && !masthead) return !canCloseRail(slot, start);
  const b = box(slot);
  if (!innerHeight || !innerWidth || b.y >= innerHeight || b.y + b.h <= 0) return false;
  if (!masthead && b.h >= 48 && b.w >= innerWidth / 3) {
    // A frame inserted after the first paint can displace a whole short
    // story before the startup timer expires. Keep that story in place.
    // The original page's prompt requests still use the area budget below.
    const afterPaint = !!paint && !startupResponse(slot, start, INITIAL_LAYOUT_MS);
    if (movesReadingText(slot, b, settled || afterPaint)) return true;
  }
  // A full-bleed ad may precede a much narrower article. Estimate the
  // moving area from the block below it when one is already laid out.
  const next = slot.nextElementSibling && box(slot.nextElementSibling);
  let column = b.w;
  if (next && next.y >= b.y + b.h && next.h >= 40 && next.w > 0) {
    column = next.w;
  } else if (slot.parentElement) {
    const parent = getComputedStyle(slot.parentElement);
    const across = parent.display.endsWith('grid') ||
      (parent.display.endsWith('flex') && parent.flexDirection.startsWith('row'));
    if (!across) column = box(slot.parentElement).w;
  }
  const area = Math.min(1, column / innerWidth) * (1 - Math.max(0, b.y) / innerHeight);
  const span = Math.max(innerWidth, innerHeight);
  if (area * b.h / span >= 0.09) return true;
  if (!closing || !b.h || b.w > innerWidth * 0.35) return false;
  const rail = slot.closest('aside,[role=complementary]');
  if (!rail) return false;
  if (rail.lastElementChild === slot && canCloseRail(slot, start)) return false;
  const now = performance.now();
  const last = railMoves.get(rail);
  const prior = last && now - last.at < 1000 ? last : undefined;
  const height = b.h + (prior?.height ?? 0);
  // Use the rail's visible height as an upper bound. Frames can settle
  // bottom first, so a slot's own top can change during the same batch.
  if (prior) {
    const columnBox = box(rail);
    const visible = Math.min(innerHeight, columnBox.y + columnBox.h) - Math.max(0, columnBox.y);
    if (columnBox.w / innerWidth * (visible / innerHeight) * height / span >= 0.07) return true;
  }
  railMoves.set(rail, { height, at: now });
  return false;
}

/** A frame can leave its painted border and spacers behind even though
 * it must keep its place. Only include a plain, closely fitting surround.
 * Treat every named or populated sibling as independent. */
function plainDecoration(el: Element): boolean {
  if (el.shadowRoot || getComputedStyle(el).backgroundImage !== 'none') return false;
  for (const pseudo of ['::before','::after']) {
    const s = getComputedStyle(el, pseudo);
    if (!['none', 'normal', '""'].includes(s.content) || s.backgroundImage !== 'none') return false;
  }
  return true;
}

function frameSurround(slot: Element): Element | null {
  const parent = slot.parentElement;
  if (!parent || parent.tagName !== 'DIV' || parent.childNodes.length > 16 ||
      slot.tagName !== 'DIV' || !slot.querySelector('iframe') ||
      parent.getAttributeNames().some(n => !['class', 'id', 'style', GROUP_ATTR].includes(n))) return null;
  for (const child of parent.childNodes) {
    if (child === slot || child.nodeType === Node.COMMENT_NODE) continue;
    if (child instanceof Text && !child.data.trim()) continue;
    if (!(child instanceof HTMLElement) || !child.matches('div:empty,span:empty') ||
        child.getAttributeNames().some(name => name !== 'style') ||
        child.getBoundingClientRect().height > 12 || !plainDecoration(child)) return null;
  }
  const inner = box(slot), outer = box(parent);
  if (inner.w < 100 || inner.h < 50 || Math.abs(outer.w - inner.w) > 24 ||
      Math.abs(outer.h - inner.h) > 24 || !plainDecoration(parent)) return null;
  return parent;
}

/** crypto.randomUUID is unavailable on insecure (http:) pages; getRandomValues is not. */
function randomId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}
const DEBUG_CAND_ATTR = 'data-winnow-cand';
const DEBUG_VERDICT_ATTR = 'data-winnow-verdict';
const DEBUG_SELF_ATTR = 'data-winnow-fself';
const SLICE_MS = 6;
/** Pages with more elements than this get a first look at the on-screen part (scan()). */
const FIRST_LOOK_ELEMENTS = 3000;
/** Built-in model: regions per message (it scores a region in microseconds). */
const BUILTIN_GROUP = 24;
/** Main-thread budget for one pump slice (describe + precheck), then yield to the page. */
const PUMP_SLICE_MS = 8;
/** Hybrid second opinions in flight per frame (each is a model-server request). */
const SERVER_IN_FLIGHT = 2;
const NEAR_PX = 1.5; // viewports: regions closer than this are judged first
/** Regions per message. Each is still its own model request; small groups return sooner. */
const GROUP = 2;
/** Messages in flight per frame. The service worker caps concurrent model requests. */
const MAX_IN_FLIGHT = 3;
/** Coalesce IntersectionObserver/mutation arrivals into one pump. */
const COALESCE_MS = 150;
const MAX_ATTEMPTS = 2;
/** Errors that mean "nothing will work until the user fixes something": stop, don't loop. */
const FATAL: ReadonlySet<BackendErrorCode> = new Set(['unreachable', 'auth', 'model-missing', 'not-configured']);

type Status = 'new' | 'queued' | 'sent' | 'judged' | 'failed';

interface Region {
  pairedPhoto?: { link: HTMLAnchorElement; href: string; photo: HTMLImageElement; src: string };
  el: Element;
  found: Found;
  /** Round 7: set before the first hide when the region is the shown tile of a slider whose
   *  other (scrolled-away) tiles carry the same disclosure (see sliderOfLabelled). */
  slider?: Element;
  /** A merged list (mergeAdLists): how many ad units it stands for, and how many of those were
   *  empty ad slots, so the counts stay per advert ("1 ad hidden · 1 empty ad slot"). */
  merged?: { units: number; empty: number };
  copy?: RowCopy;
  /** Bound the time a short offscreen row can wait for sibling verdicts. */
  rowWaitStart?: number;
  /** A child frame's self-report arrived while this region's description was with the model:
   *  the answer is for a description without it, so the region is judged again. */
  selfStale?: boolean;
  /** Judged again while hidden: use the kept description (with the frame's part refreshed). */
  keepDesc?: boolean;
  /** What an early-hidden region held when it was hidden: the site's own content that joins it later shows it again. */
  held?: { text: number; links: number };
  /** Since when this labelled region has waited for its frame to say what it shows (round 10). */
  waitFrom?: number;
  status: Status;
  sig: string;
  /** While hidden: its content, read without layout, when it was last found unchanged (rawContent). */
  raw?: string;
  /** While hidden: the page has emptied it. What is put in it next is looked at at once: the page may take it out again. */
  emptied?: boolean;
  desc?: CandidateDescriptor;
  /** The model's raw verdict. */
  verdict?: Judgement;
  /** Policy outcome (model + structural evidence), recomputed when the threshold changes. */
  decision?: Decision;
  /** Merged widget regions carry a fixed decision. */
  fixedDecision?: Decision;
  /**
   * Set when the model was not asked: the policy can't hide this region whatever the model
   * says (a FORBID fact, or no PERMIT evidence), so a request would only cost time.
   */
  skip?: Decision;
  logId?: string;
  /** Hybrid: the built-in model was unsure and the model server has been asked. */
  escalated?: 'queued' | 'sent' | 'done';
  /** Label-log ids of list items merged into this region. */
  logIds?: string[];
  hidden: 'no' | 'hold' | 'hide';
  /** Blanked on a frame's quiet report, before its settled one: never closed until that agrees (G4). */
  guess?: boolean;
  /** Times the page undid this hide (removed the marker or forced it visible); see `tamperMo`. */
  tamper?: number;
  /** The page kept undoing the hide: Winnow stopped re-applying it and no longer counts it. */
  lost?: boolean;
  /** The page undid this hide more than MAX_TAMPER times; Winnow re-applies it at this time. */
  retryAt?: number;
  /** The user pressed Undo after "Hide this". */
  undone?: boolean;
  userKeep: boolean;
  /** Set when the user hid this with "Hide this": the id of their rule. */
  userHide?: string;
  stripWatch?: { disconnect(): void; onForm?: () => void; signal?: (id: string, changed: boolean | 'candidate') => boolean };
  playerMask?: { fixes: Fixes; display: string };
  /** The reader reopened the player, possibly before the save finished. */
  playerRequested?: boolean;
  /** Clear this item's Undo when its hide ends, including a rule removed elsewhere. */
  dismissNotice?: ReturnType<Toast['action']>;
  /** Structural key (src/content/picker.ts#elementShape) for the user's "Not an ad" rules. */
  shape?: string;
  queuedAt: number;
  attempts: number;
  lastError?: string;
  lastCode?: BackendErrorCode;
  restoreInline?: { display: string; priority: string } | null;
  /** Round 8 (N1/N5): a pop-up hidden as one unit, with what was changed so that the page works
   *  without it (popupHide.ts). Undone with the region. */
  unit?: HiddenUnit;
  /** Round 8 (item 8): hidden by the early pass on its label and structure alone, before the
   *  model's answer; the answer confirms it or shows it again. */
  early?: boolean;
}

class Winnow {
  private docId = randomId();
  private generation = 0;
  private hello: HelloResponse | null = null;
  private running = false;
  private revealed = false;
  /** Chips already dismissed during this review. This is not a saved correction. */
  private reviewed = new WeakSet<Region>();
  private regions = new Map<Element, Region>();
  private queue: Region[] = [];
  /** Hybrid: regions waiting for a model-server second opinion. */
  private escQueue: Region[] = [];
  private escInFlight = 0;
  private inFlight = 0;
  private batchId = 0;
  /**
   * Model-server verdicts by verdictCacheKey, per document only, never persisted. The built-in
   * model is not cached: it scores a region in well under a millisecond, and a key coarse
   * enough to hit would let one region's verdict hide another (reviewer round 2, N1).
   */
  private cache = new Map<string, Judgement>();
  private overlay = new Overlay();
  private mo: MutationObserver | null = null;
  private io: IntersectionObserver | null = null;
  private holdIo: IntersectionObserver | null = null;
  /**
   * Watches hidden regions only (their `data-winnow` and `style`): a page that strips the
   * marker or forces the element visible gets it re-applied; after MAX_TAMPER undos Winnow
   * re-applies it after a growing pause and reports it as "undone by the page" (M4).
   */
  private tamperMo: MutationObserver | null = null;
  /** Out-of-view regions waiting to collapse together (see apply). */
  /** Has the reader scrolled, clicked or typed on this page yet (round 7: holes in view)? */
  private engaged = false;
  /** A scan has run on this page (not only the user's own picks or "Hide this" rules). */
  private scanned = false;
  /** "Hide this" rules not applied on this visit (too big, or an open modal). */
  private readonly skippedRules = new Set<string>();
  private skippedNotice?: { id: string; dismiss: () => void };
  private collapseNow = false;
  private collapseQueue = new Set<Region>();
  /** In-view regions to write at the end of the current task (see apply). */
  private writeQueue = new Set<Region>();
  private writeScheduled = false;
  private collapseTimer: ReturnType<typeof setTimeout> | undefined;
  private collapseOnScroll: (() => void) | null = null;
  private collapseFrame = 0;
  /** Wrappers emptied by hiding all their items (see updateGroups). */
  private groups = new Set<Element>();
  private surroundResize?: ResizeObserver;
  private surroundParents = new WeakSet<Element>();
  private groupTimer: ReturnType<typeof setTimeout> | undefined;
  private listening = false;
  private pendingRoots = new Set<Element>();
  private dirtyRegions = new Set<Region>();
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private pumpTimer: ReturnType<typeof setTimeout> | undefined;
  private reportTimer: ReturnType<typeof setTimeout> | undefined;
  /** A run from the keyboard shortcut shows its progress and result on the page. */
  private toast: Toast | null = null;
  private toastPending = false;
  /** The first-look pass (on-screen part first) runs once per document. */
  private firstLookDone = false;
  private scanning = 0;
  private error: string | undefined;
  private errorCode: BackendErrorCode | undefined;
  private lastUrl = location.href;
  private latencies: number[] = [];
  private latencyLog: number[] = [];
  private limited = false;
  /** Kept regions dropped from the live budget far from the reader; not proposed again. */
  private settled = new WeakSet<Element>();
  private onLimitedScroll: (() => void) | null = null;
  /** Has any answer arrived for this document/view yet? (slow start, see pump) */
  private answered = false;
  /** Set by a user-triggered run: collapse hidden regions at once instead of holding their space. */
  private userRun = false;
  private pointerDown = false;
  private dead = false;
  private picker: Picker | null = null;

  async init(): Promise<void> {
    // PDF and image viewers get the content script too (their wrapper documents match
    // http/https); there is nothing to do there, and saying hello would make the popup offer
    // site actions on them.
    if (!/html/i.test(document.contentType)) return;
    // Round 7: every frame keeps track of its child frames' tokens, and every child frame
    // describes itself to its parent (content/frameSelf.ts). That is all a small frame does.
    this.relay = new FrameRelay((m) => this.send(m), (f) => this.onKidFrame(f));
    this.relay.start();
    const child = window !== window.top;
    // Esc in a frame that holds focus closes the top frame's picker, if it is open (round 9).
    if (child) {
      addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && e.isTrusted) void this.send({ type: 'pickerEsc' });
      }, true);
    }
    // Script-written and srcdoc frames (ad creatives, but also rich-text editors) only report.
    // So do ad-sized ones. (They normally get frames.js, which does only that.)
    if (child && smallFrame()) return;
    this.relay.persistent = true;
    chrome.runtime.onMessage.addListener((msg: SwToContent, _sender, sendResponse) => {
      if (this.dead || msg.type === 'playerWatch') return false;
      this.onMessage(msg).then(sendResponse, () => sendResponse(undefined));
      return true;
    });
    // A newer copy of this script (after an extension update) takes over this page. The page
    // can fire this event too, so only a copy whose extension context is gone (orphaned by
    // the update) stands down; a live copy ignores it.
    addEventListener('winnow-takeover', () => {
      if (!this.contextAlive()) this.retire();
    });
    // Decision 8: in Automatic mode the early pass starts from stored settings at once.
    if (window === window.top) this.provisionalHello();
    await this.sayHello();
    if (window === window.top) {
      // Leaving the page (a new document is committing, or this one goes into the
      // back/forward cache): the toolbar count must not outlive it.
      addEventListener('pagehide', () => void this.send({ type: 'bye', docId: this.docId }));
    }
    addEventListener('pageshow', (e) => {
      if ((e as PageTransitionEvent).persisted) {
        // Restored from the back/forward cache: we're a live document again.
        this.docId = randomId();
        void this.sayHello();
      }
    });
  }

  private relay: FrameRelay | null = null;
  private relayToken(f: Element): string | undefined {
    return this.relay?.kids.get(f);
  }
  private kidFrames = new Set<Element>();
  // A token is stable across updates within one frame document. Track
  // the specific read too, so two replies can't overwrite in reverse order.
  private kidRead = new WeakMap<Element, object>();
  private lastUrgentRead = -Infinity;
  private kidTimer: ReturnType<typeof setTimeout> | undefined;

  /** A child frame announced (or refreshed) its self-report: fetch it, then re-judge its region. */
  private onKidFrame(f: Element): void {
    this.kidFrames.add(f);
    const prior = frameSelves.get(f);
    // Refresh a previously measured offer without making a replacing
    // service wait for another ordinary batch. The notification carries
    // no verdict. Only a report fetched from the worker can change one.
    const now = performance.now();
    if (prior && (prior.quiet || !prior.early) && now - this.lastUrgentRead >= 100 &&
        this.running && this.hello?.run.enabled) {
      const owner = this.ownerRegion(f);
      if (owner && !owner.userHide && !owner.userKeep &&
          (owner.hidden !== 'no' || owner.status === 'sent' || owner.status === 'queued')) {
        this.lastUrgentRead = now;
        clearTimeout(this.kidTimer);
        void this.fetchKidSelves();
        return;
      }
    }
    if (!this.kidTimer) this.kidTimer = setTimeout(() => void this.fetchKidSelves(), 32);
  }

  private async fetchKidSelves(): Promise<void> {
    this.kidTimer = undefined;
    // Only a document Winnow runs in reads its frames' reports (a small child frame relays
    // tokens upward and never asks; a page on "Never run on" asks nothing).
    if (!this.hello?.run.enabled) {
      this.kidFrames.clear();
      return;
    }
    const frames = [...this.kidFrames].filter((f) => f.isConnected);
    this.kidFrames.clear();
    const tokens = new Map<string, Element>();
    for (const f of frames) {
      const t = this.relayToken(f);
      if (t) tokens.set(t, f);
    }
    if (!tokens.size) return;
    const read = {};
    const generation = this.generation;
    for (const f of tokens.values()) this.kidRead.set(f, read);
    const res = (await this.send({ type: 'frameSelfGet', tokens: [...tokens.keys()] })) as Record<string, FrameSelf> | undefined;
    if (!res || this.dead || !this.hello?.run.enabled || this.generation !== generation) return;
    let any = false;
    let restore = false;
    for (const [t, f] of tokens) {
      const self = res[t];
      if (!self || !f.isConnected || this.relayToken(f) !== t || this.kidRead.get(f) !== read) continue;
      const before = frameSelves.get(f);
      frameSelves.set(f, self);
      if (before && JSON.stringify(before) === JSON.stringify(self)) continue;
      // The region holding this frame is judged again with what the frame said.
      const owner = this.ownerRegion(f);
      if (self.inputs || self.password) owner?.stripWatch?.onForm?.();
      if (!owner || this.regions.get(owner.el) !== owner || owner.userHide || owner.userKeep) continue;
      if (owner.status === 'queued' && owner.waitFrom !== undefined && (!self.early || self.quiet)) {
        this.schedulePump(0);
        continue;
      }
      if (owner.status === 'sent') {
        owner.selfStale = true; // described before the report: judged again when the answer lands
        continue;
      }
      if (owner.status !== 'judged') continue; // not described yet: its description will include the report
      // Judged again, but a hidden region stays hidden meanwhile: its old verdict stands until the
      // new one lands, and it is shown only if that says keep (round 7, H4: adverts flashed back
      // for ~150 ms each time a frame reported). A hidden region can't be measured again, so its
      // description is kept and only the frame's part (read from attributes and the report) is
      // refreshed.
      if (owner.hidden !== 'no' && owner.desc) {
        const fi = frameInfo(owner.el);
        if (fi) {
          const wasOffer = disclosedFrameOffer(owner.desc);
          owner.desc = { ...owner.desc, frame: fi };
          if (wasOffer && !disclosedFrameOffer(owner.desc)) owner.desc.label = null;
        }
        owner.keepDesc = true;
        // A hidden offer may now hold a working feature or news. Let the
        // usual keep checks run without another scroll batching delay.
        if (self.linksSite || self.inputs || self.playerCtl || self.independentContent) restore = true;
      }
      owner.skip = undefined;
      owner.attempts = 0;
      owner.status = 'new';
      this.enqueue(owner);
      any = true;
    }
    if (restore && this.running) this.pump();
    else if (any && this.running) this.schedulePump();
  }

  /** False once the extension was reloaded or updated under this (now orphaned) copy. */
  private contextAlive(): boolean {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  }

  /** Superseded by a newer build: undo everything and go quiet. */
  private retire(): void {
    if (this.retired) return;
    this.retired = true;
    this.dead = true;
    this.surroundResize?.disconnect();
    this.stop(true);
  }
  private retired = false;

  /**
   * The extension went away under this page (reloaded, updated or removed). What is hidden stays
   * hidden until the page is loaded again or a new copy takes over; nothing more is looked for,
   * and nothing comes back by itself at a later moment (round 10, G14).
   */
  private quiet(): void {
    if (this.dead) return;
    this.dead = true;
    this.running = false;
    this.generation++;
    this.stopEarly();
    for (const o of [this.mo, this.io, this.holdIo, this.ruleMo, this.tamperMo]) o?.disconnect();
    this.mo = this.io = this.holdIo = this.ruleMo = this.tamperMo = null;
    for (const t of [this.flushTimer, this.pumpTimer, this.collapseTimer, this.groupTimer, this.componentTimer, this.guardTimer, this.awayTimer]) clearTimeout(t);
    if (this.onLimitedScroll) removeEventListener('scroll', this.onLimitedScroll);
    if (this.collapseOnScroll) removeEventListener('scroll', this.collapseOnScroll);
    // Hides decided but not written yet are written now; none is left half done.
    for (const r of this.regions.values()) if (r.hidden !== 'no' && !this.revealed && r.el.isConnected) r.el.setAttribute(STATE_ATTR, r.hidden);
    this.picker?.stop();
    this.overlay.destroy();
  }

  private async sayHello(): Promise<void> {
    const hello = (await this.send({ type: 'hello', docId: this.docId, url: location.href, top: window === window.top, title: document.title, build: BUILD })) as HelloResponse | undefined;
    if (!hello) return;
    // The worker registers this frame afresh on hello, including SPA routes.
    // Its copy of the summary is empty even when our counts haven't changed.
    this.lastReport = '';
    this.applyHello(hello);
  }

  private applyHello(hello: HelloResponse): void {
    const prev = this.hello;
    this.hello = hello;
    // Provisional automatic mode can finish before the worker supplies
    // the debug setting. Publish only a completed pass, never inferred zeros.
    if (this.earlyMeasured && hello.debug && hello.run.enabled && hello.run.auto) this.recordEarly();
    else if (prev?.debug) document.documentElement?.removeAttribute('data-winnow-early');
    const notice = this.skippedNotice;
    if (notice && (!hello.run.enabled || !hello.userRules?.hide.some((rule) => rule.id === notice.id))) {
      notice.dismiss();
      this.skippedNotice = undefined;
    }
    if (!hello.run.enabled) {
      if (this.running || this.regions.size) this.stop(true);
      this.ruleMo?.disconnect();
      this.ruleMo = null;
      this.report();
      return;
    }
    if (prev && this.running && (prev.threshold !== hello.threshold || prev.highlightOnly !== hello.highlightOnly || prev.debug !== hello.debug)) {
      for (const r of this.regions.values()) this.apply(r);
      this.refreshOverlay();
    }
    // A rule removed (Settings, another tab's notice): what it hid here comes back (round 8).
    const live = new Set((hello.userRules?.hide ?? []).map((h) => h.id));
    for (const r of [...this.regions.values()]) {
      if (!r.userHide || r.userHide === 'pending' || r.userHide === 'unsaved' || live.has(r.userHide)) continue;
      this.forget(r);
    }
    for (const [id, us] of this.looseUnits) {
      if (live.has(id)) continue;
      for (const u of us.reverse()) u.undo();
      this.looseUnits.delete(id);
    }
    if (!hello.run.auto || hello.highlightOnly) {
      this.stopEarly();
      // Started from stored settings that the worker does not confirm: give back what it hid.
      if (!this.running) for (const r of [...this.regions.values()]) if (r.early) this.forget(r);
    }
    if (hello.run.auto && !this.running) this.startWhenReady();
    // The user's own "Hide this" rules apply in every mode, scanning or not (N4, N7).
    this.watchRules();
    this.report();
  }

  /** Watches for content to re-apply "Hide this" rules on (see watchRules). */
  private ruleMo: MutationObserver | null = null;
  private ruleFrame = 0;

  /**
   * The user's own "Hide this" rules apply on every visit, in every mode, before and after a
   * scan: the user asked for exactly these elements to go. Only "Never run on" turns them off
   * (applyHello stops everything there). Round 8 (N7): applied in the same task as the
   * mutation that adds or redraws a matching node, so it is never painted; a dialog that opens
   * later is caught too. Nothing is sent to any model.
   */
  private watchRules(): void {
    if (this.dead || !this.hello?.run.enabled) return;
    const go = (records?: MutationRecord[]) => {
      if (this.dead || !this.hello?.run.enabled) return;
      const before = this.regions.size;
      if (records && !this.revealed) this.checkGrowingPicks(records);
      this.applyUserHides();
      if (this.popupGuard) this.scheduleGuard();
      if (this.regions.size !== before) {
        this.refreshOverlay();
        this.report();
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => go(), { once: true });
    else go();
    if (this.ruleMo || !this.hello.userRules?.hide?.length) return;
    this.ruleMo = new MutationObserver((records) => {
      if (!this.hello?.userRules?.hide?.length) return;
      const t0 = performance.now();
      go(records);
      // A page that mutates constantly must not pay for this on every batch: when a pass is
      // slow, the next ones wait for a frame.
      if (performance.now() - t0 > 4 && !this.ruleFrame) {
        this.ruleMo?.disconnect();
        this.ruleFrame = requestAnimationFrame(() => {
          this.ruleFrame = 0;
          this.ruleMo = null;
          this.watchRules();
        });
      }
    });
    this.ruleMo.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
    for (const e of [document.documentElement, document.body]) if (e) this.ruleMo.observe(e, { attributes: true, attributeFilter: ['class', 'style', 'open'] });
  }

  /** A small matching placeholder can turn into the whole page. Recheck
   * only plain saved items that gained children. Measure them together,
   * before paint, with their original geometry restored. */
  private checkGrowingPicks(records: MutationRecord[]): void {
    const growing = new Set<Region>();
    for (const rec of records) {
      if (!rec.addedNodes.length || !(rec.target instanceof Element)) continue;
      const r = this.ownerRegion(rec.target);
      if (r?.userHide && r.hidden !== 'no' && !r.unit && r.el.isConnected) growing.add(r);
    }
    if (!growing.size) return;
    const items = [...growing];
    const unsafe = this.asShown(items, () => items.filter(r => tooBig(r.el) &&
      !popupUnitFor(r.el, () => !checkPage({ scroll: false }).ok).popup));
    for (const r of unsafe) {
      this.forget(r);
      this.skipRule(r.userHide!, SKIP_TOO_BIG);
    }
  }

  private guardTimer: ReturnType<typeof setTimeout> | undefined;
  private scheduleGuard(): void {
    if (this.guardTimer) return;
    this.guardTimer = setTimeout(() => {
      this.guardTimer = undefined;
      this.guardPopups();
    }, 200);
  }

  /**
   * Automatic runs wait for load, and never run in a prerendered or background tab: the
   * scan starts when the page is actually shown.
   */
  private startWhenReady(): void {
    const doc = document as Document & { prerendering?: boolean };
    if (doc.prerendering) {
      document.addEventListener('prerenderingchange', () => this.startWhenReady(), { once: true });
      return;
    }
    if (document.visibilityState === 'hidden') {
      const onVis = () => {
        if (document.visibilityState === 'hidden') return;
        document.removeEventListener('visibilitychange', onVis);
        this.startWhenReady();
      };
      document.addEventListener('visibilitychange', onVis);
      return;
    }
    // Round 8 (item 8): the early pass. From document start, candidates are judged on their
    // label and structure as soon as they have layout (a frame callback, so before they are
    // painted): at the first frame after the DOM is ready and at the frame after each
    // insertion. What is certain from those alone is hidden before it is painted; everything
    // else (and the early hides too) goes to the model in the full pass, at the load event as
    // before. Adverts the early pass cannot decide can still show for a moment (README, M7).
    this.startEarly();
    if (document.readyState === 'complete') {
      this.start();
      return;
    }
    // What arrives after the first scan is scanned as it arrives. The page is scanned once more
    // at load only if something that can change its layout finished loading in between (round
    // 10, F10): a picture, a frame, a style sheet.
    let loads = 0;
    let before = 0;
    const onLoads = () => void loads++;
    document.addEventListener('load', onLoads, true);
    const early = () => requestAnimationFrame(() => setTimeout(() => {
      noteLayout();
      before = loads;
      this.start();
    }, 0));
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', early, { once: true });
    else early();
    addEventListener(
      'load',
      () => {
        document.removeEventListener('load', onLoads, true);
        if (!this.running) this.start();
        else if (document.body && !this.dead && loads > before) void this.scan(document.body);
      },
      { once: true },
    );
  }

  // ---------------------------------------------------------------- early pass (item 8)

  /**
   * Where Automatic runs, the service worker has registered auto.js, which says so at
   * document_start (background/autoScript.ts): enough to start the early pass before the
   * worker answers hello. Sites with "Not an ad" rules are left out there. The worker's hello
   * replaces this and is the authority; if it disagrees, what the early pass hid comes back
   * (applyHello).
   */
  private provisional: HelloResponse | null = null;
  private get hx(): HelloResponse | null {
    return this.hello ?? this.provisional;
  }

  private provisionalHello(): void {
    const w = window as unknown as { __winnowAuto?: boolean; __winnowEarly?: () => void };
    const go = () => {
      if (this.hello || this.dead || this.provisional) return;
      this.provisional = { run: { enabled: true, auto: true, reason: 'auto-mode' }, threshold: 1, highlightOnly: false, debug: false, maxCandidates: 0, backend: 'builtin', hybrid: false };
      this.startEarly();
    };
    // The two scripts may run in either order.
    if (w.__winnowAuto) go();
    else w.__winnowEarly = go;
  }

  private earlyMo: MutationObserver | null = null;
  private earlyRoots = new Set<Element>();
  private earlyFrame = 0;
  private earlyWhole = true;
  /** Every part of the page has been walked for labels, or the observer has seen it arrive. */
  private earlyCovered = false;
  private earlySeen = new Set<Element>();
  /** Early hides the model's answer later showed again (debug: data-winnow-early). */
  private earlyStats = { hidden: 0, undone: 0, passes: 0, firstAt: 0, startAt: 0, firstPassAt: 0, units: 0 };

  private earlyMeasured = false;

  private recordEarly(): void {
    this.earlyMeasured = true;
    if (this.hx?.debug) document.documentElement.setAttribute('data-winnow-early', JSON.stringify(this.earlyStats));
  }

  private startEarly(): void {
    if (this.earlyMo || this.dead || !this.hx?.run.auto || this.hx!.highlightOnly) return;
    this.earlyStats.startAt = Math.round(performance.now());
    this.earlyMo = new MutationObserver((records) => {
      for (const rec of records) for (const n of rec.addedNodes) if (n.nodeType === Node.ELEMENT_NODE && !isOwnUi(n as Element)) this.earlyRoots.add(n as Element);
      if (this.earlyRoots.size) this.scheduleEarly();
    });
    this.earlyMo.observe(document, { childList: true, subtree: true });
    // What is already there is looked at now, not at the next insertion: a page that arrives
    // in parts shows its first part until then (round 9, F3).
    this.earlyCovered = !document.body;
    if (document.body) {
      this.earlyWhole = true;
      this.scheduleEarly();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => {
      this.earlyWhole = true;
      this.scheduleEarly();
    }, { once: true });
  }

  private stopEarly(): void {
    this.earlyMo?.disconnect();
    this.earlyMo = null;
    if (this.earlyFrame) cancelAnimationFrame(this.earlyFrame);
    this.earlyFrame = 0;
    this.earlyRoots.clear();
    this.earlySeen.clear();
  }

  private scheduleEarly(): void {
    if (this.earlyFrame) return;
    // A frame callback runs once the page can render (its stylesheets are in) and before the
    // frame is painted.
    this.earlyFrame = requestAnimationFrame(() => {
      this.earlyFrame = 0;
      if (firstLayout === undefined && document.body) setTimeout(noteLayout, 0);
      void this.earlyPass();
    });
  }

  private async earlyPass(): Promise<void> {
    if (this.dead || !this.hx?.run.enabled || !this.hx!.run.auto || this.hx!.highlightOnly || this.revealed || !document.body) return;
    if (this.running) this.checkUrl(); // a new page inside the old one: known before its first hide
    const whole = this.earlyWhole;
    this.earlyWhole = false;
    const added = this.earlyRoots;
    this.earlyRoots = new Set();
    // Round 9 (F10): nothing measurable on a page with no label text. A walk over short text
    // nodes (no styles, no layout) finds the places that may hold a strong disclosure; only
    // the units around those, in the band, go to discovery. Each part of the page is walked
    // once, when it arrives (round 10): an element whose parent arrived with it is inside the
    // parent's walk. Labels found before are looked at again when something arrives beside
    // them, and all of them when the page is complete.
    let labels: Element[];
    const again = [...this.earlySeen].filter((el) => el.isConnected || (this.earlySeen.delete(el), false));
    if (whole && !this.earlyCovered) {
      labels = earlyLabels([document.body]);
      this.earlyCovered = true;
    } else {
      const tops: Element[] = [];
      for (const el of added) if (el.isConnected && !(el.parentElement && added.has(el.parentElement))) tops.push(el);
      const set = new Set(tops.length ? earlyLabels(tops) : []);
      for (const el of again) if (whole || tops.length > 40 || tops.some((t) => t.parentElement?.contains(el))) set.add(el);
      labels = [...set];
    }
    for (const el of labels) this.earlySeen.add(el);
    if (!labels.length) {
      this.recordEarly();
      return;
    }
    this.earlyStats.passes++;
    this.earlyStats.firstPassAt ||= Math.round(performance.now());
    // Collapsing the top few ads can bring several more into the first screen before paint.
    // Bound the work by rendered labels, not by hidden accessibility copies. A second
    // piece of a streaming grid can move into view as soon as the first cards disappear.
    const candidates: [Element, number][] = [];
    const top = -innerHeight * 0.25;
    for (const el of labels) {
      const b = el.getBoundingClientRect();
      if (b.bottom >= top && b.top <= innerHeight * 4 && (b.width || b.height)) candidates.push([el, b.top]);
    }
    const lookAhead = !this.engaged && candidates.length <= 16 && this.earlyStats.passes <= 3;
    const band = { top, bottom: innerHeight * (lookAhead ? 4 : 1.25) };
    const units = new Set<Element>();
    for (const [el, y] of candidates) if (y <= band.bottom) units.add(unitRoot(el));
    const near = [...units].filter((el) => ![...units].some((o) => o !== el && o.contains(el)));
    this.earlyStats.units += near.length;
    const gen = this.generation;
    let hid = 0;
    // Each part is looked at from its parent, as the full pass does (scanRootFor): seen from
    // inside, a carousel that is itself the unit could only lose its heading or one tile.
    const byParent = new Map<Element, Set<Element>>();
    for (const el of near) {
      const root = el.parentElement ?? el;
      byParent.set(root, (byParent.get(root) ?? new Set()).add(el));
    }
    for (const [root, only] of byParent) {
      if (!root.isConnected) continue;
      const found = await discover(root, { ...(only.has(root) ? {} : { only }), sliceMs: 1e9, isKnown: (el: Element) => this.regions.has(el), cancelled: () => this.dead || gen !== this.generation, band });
      // Removing one card can bring a previously offscreen paragraph
      // into view. It hasn't been painted there yet. Share only that
      // geometry within this synchronous batch, never across an await.
      const belowFold = found.length > 1 ? new Set<Element>() : undefined;
      for (const f of found) {
        // An off-screen recommendation strip can be judged as one widget in the
        // full pass. Avoid repeatedly hiding, measuring and releasing each tile.
        if (f.list && f.list.getBoundingClientRect().top > innerHeight * 1.25) continue;
        if (this.earlyHide(f, false, false, belowFold)) hid++;
      }
    }
    if (hid) {
      if (!this.earlyStats.firstAt) this.earlyStats.firstAt = Math.round(performance.now());
      if (this.running) this.pump();
      this.report();
    }
    this.recordEarly();
  }

  /**
   * Hide a found region now if its label and structure alone decide it: a whole unit carrying its
   * own strong disclosure (L1), a frame titled as an advert (L2) or a sponsored link rail (L3),
   * and nothing that forbids hiding it. The model still judges it in the full pass.
   */
  private earlyHide(f: Found, recheckPicture = false, alreadyCollapsed = false, belowFold?: Set<Element>): boolean {
    if (stillOpen(f.el)) return false; // more of it may be on its way
    // The first products can arrive before enough peers exist to recognise
    // their cards. Hiding just the title now makes its label invisible to
    // the full scan, permanently separating it from the product picture.
    if (document.readyState === 'loading' && !f.el.querySelector('img, picture') &&
        f.el.querySelector('h1, h2, h3, h4, [role=heading]')) {
      // A heading can be complete while the row of products that it
      // labels is still being parsed beside it. Let the full scan see
      // both before choosing between the heading and the entire list.
      const parent = f.el.parentElement;
      if (parent && (stillOpen(parent) || parent.querySelector('ol, ul, [role=list]'))) return false;
      const item = f.el.parentElement?.closest('li, article, [role=listitem], [role=article]');
      if (item?.querySelector('a[href] img, a[href] picture')) return false;
    }
    if (!this.hx || this.regions.has(f.el) || this.overlapsTracked(f.el) || this.settled.has(f.el)) return false;
    for (const r of this.regions.values()) if (f.el.contains(r.el)) return false;
    // A frame is decided with its own report (what it shows, whose it is), which an empty or
    // still-loading frame has not sent yet: a captioned box around the site's own feed frame
    // would be hidden on its caption alone, and the full pass keeps the early description.
    // A standard-sized frame can also be a publisher's own feed. Even a
    // third-party address and an ad-sized box do not establish what is inside.
    if (f.el.matches('iframe,frame,object,embed') || f.el.querySelector('iframe,frame,object,embed')) return false;
    const d = describe(f, recheckPicture);
    if (forbidden(d)) return false;
    const banner = disclosedBanner(d);
    if (!(ownsDisclosure(d) || adTitledFrame(d) || sponsoredRail(d) || banner)) return false;
    // The one shown tile of a slider of labelled tiles: the full pass hides the slider whole;
    // an early hide of the tile alone would leave the rest of the slider showing.
    if (d.facts?.labelUnit && d.label && f.el.parentElement && sliderOfLabelled(f.el.parentElement, f.el, d.label.text)) return false;
    const sig = signature(d);
    const shape = elementShape(f.el);
    if (correctedPictureOrSlot(this.hx!.userRules, f.el, sig, shape)) return false;
    if (protectedReason(f.el, box(f.el), f.fixed, !!d.facts?.labelUnit, f.label?.el ?? null)) return false;
    if (this.revealed) return false;
    // Once the reader has started, an advert arriving in view keeps its space like any other
    // automatic hide (N8): the early pass makes it blank at once, and it closes after it has left
    // the window (closeAway), never while it is in view.
    const b = box(f.el);
    // A compact grid can reflow a whole row of controls before the browser
    // publishes its first paint entry. Keep visible offers in the grid.
    const hold = !alreadyCollapsed && !f.fixed && b.y < innerHeight && b.y + b.h > 0 &&
      (this.engaged || isActionCard(d.facts) || (!this.freshView && paintedStoryPicture(f.el, d, b, belowFold)));
    const r: Region = { el: f.el, found: f, status: 'new', sig, desc: d, shape, keepDesc: true, early: true, held: contentOf(f.el), hidden: hold ? 'hold' : 'hide', userKeep: false, queuedAt: 0, attempts: 0 };
    this.rememberOffer(r);
    this.regions.set(f.el, r);
    if (this.hx!.debug) f.el.setAttribute(DEBUG_CAND_ATTR, f.kind);
    f.el.setAttribute(STATE_ATTR, r.hidden);
    if (banner) {
      const caption = adjacentCaption(f.el);
      if (caption) {
        caption.setAttribute(GROUP_ATTR, r.hidden);
        this.groups.add(caption);
      }
    }
    if (hold) {
      this.holdIo?.observe(f.el);
    }
    this.enforce(r);
    this.watchTamper(r);
    this.earlyStats.hidden++;
    if (this.running) this.enqueue(r);
    return true;
  }

  private async onMessage(msg: SwToContent): Promise<unknown> {
    switch (msg.type) {
      case 'playerSignal':
        if (this.hello?.run.enabled) for (const r of this.regions.values()) {
          if (r.stripWatch?.signal?.(msg.id, msg.changed)) return true;
        }
        return false;
      case 'run':
        if (msg.via === 'shortcut' && window === top) {
          this.toast ??= new Toast();
          this.toast.show('Winnow: scanning…');
          this.toastPending = true;
        }
        if (!this.hello) await this.sayHello();
        if (this.hello?.run.enabled) {
          this.userRun = true;
          this.halted = false;
          this.finished = false;
          if (this.running) this.rescan();
          else if (!document.body && !this.startPending) {
            // Still loading (N14): start as soon as there is a page, and say "scanning" now.
            this.startPending = true;
            document.addEventListener('DOMContentLoaded', () => {
              this.startPending = false;
              this.start();
            }, { once: true });
          } else this.start();
          // The rest of a page still arriving is scanned as it comes (decision 8 starts the
          // script at document start): the scan is not "done" until the page is (N14).
          if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => this.report(), { once: true });
          // Regions already held in place by an earlier automatic pass collapse now.
          for (const r of this.regions.values()) if (r.hidden === 'hold' && !this.revealed) this.collapse(r);
        } else if (this.toastPending) {
          this.toastPending = false;
          this.toast?.show('Winnow is paused on this site', 2500);
        }
        // Say "scanning" now, before discovery: the popup and badge change at once.
        this.report(true);
        return { ok: true };
      case 'stop':
        this.stop(true);
        return { ok: true };
      case 'halt':
        // Stop (N13): end the scan now; what is hidden stays hidden.
        if (this.running) {
          this.stop(false);
          // What was waiting for its answer is let go, so "Scan again" finds and judges it anew;
          // what is hidden stays hidden.
          for (const r of [...this.regions.values()]) if (r.status !== 'judged' && r.hidden === 'no' && !r.userHide) this.forget(r);
          this.halted = true;
          this.report(true);
        }
        return { ok: true };
      case 'reveal':
        this.setReveal(msg.on);
        return { ok: true };
      case 'settings':
        this.applyHello(msg.hello);
        return { ok: true };
      case 'getState':
        if (msg.forDocument && msg.forDocument !== this.docId) return undefined;
        return this.state();
      case 'dump':
        return this.hello?.debug ? this.dump() : null;
      case 'probe':
        return this.hello?.debug ? this.probe() : null;
      case 'showPopup':
        this.showPopups();
        return { ok: true };
      case 'pickerEsc':
        if (this.picker?.active) this.picker.stop();
        return { ok: true };
      case 'pick':
        if (!this.hello) await this.sayHello();
        if (!this.hello?.run.enabled) return { ok: false };
        this.startPicker();
        // Across processes the child can still receive pointer input after
        // the first paint of the top layer. Install capture immediately and
        // allow another compositor update before signalling readiness.
        if (document.querySelector('iframe')) {
          await twoFrames();
          if (document.visibilityState === 'visible' && this.picker?.active) await twoFrames(60);
        }
        return { ok: true };
    }
    return undefined;
  }

  private send(msg: ContentToSw): Promise<unknown> {
    try {
      if (!chrome.runtime?.id) throw new Error('orphaned');
      return chrome.runtime.sendMessage(msg).catch(() => undefined);
    } catch {
      // Extension reloaded/updated: this script is orphaned.
      this.quiet();
      return Promise.resolve(undefined);
    }
  }

  // ---------------------------------------------------------------- run

  private start(): void {
    if (this.running || !this.hello?.run.enabled || !document.body || this.dead) return;
    this.running = true;
    this.scanned = true;
    this.error = undefined;
    this.errorCode = undefined;
    this.observe();
    // Regions the early pass hid wait for the model's answer like any other.
    // So does what an earlier run left hidden without its answer (stopped half-way, F5).
    for (const r of this.unanswered()) this.enqueue(r);
    if (this.regions.size) this.pump();
    // A page that loads within one frame gets here before its early pass has run. The early pass
    // goes first: what the scan already tracks it leaves to the model's answer, and that comes
    // after the first paint (round 10, F3).
    if (this.earlyFrame) {
      cancelAnimationFrame(this.earlyFrame);
      this.earlyFrame = 0;
      const gen = this.generation;
      void this.earlyPass().then(() => {
        if (gen === this.generation) void this.scan(document.body);
      });
    } else void this.scan(document.body);
  }

  private rescan(): void {
    this.error = undefined;
    this.errorCode = undefined;
    for (const r of this.regions.values()) {
      if (r.status === 'failed') {
        r.status = 'new';
        r.attempts = 0;
      }
      if (r.status === 'new' && !this.queue.includes(r)) this.enqueue(r);
    }
    void this.scan(document.body);
    this.pump();
  }

  private stop(unhide: boolean): void {
    this.running = false;
    clearTimeout(this.groupTimer);
    this.groupTimer = undefined;
    this.updateGroups();
    if (this.onLimitedScroll) removeEventListener('scroll', this.onLimitedScroll);
    this.onLimitedScroll = null;
    if (this.collapseOnScroll) removeEventListener('scroll', this.collapseOnScroll);
    this.collapseOnScroll = null;
    if (this.collapseFrame) cancelAnimationFrame(this.collapseFrame);
    this.collapseFrame = 0;
    this.mo?.disconnect();
    this.io?.disconnect();
    this.holdIo?.disconnect();
    this.mo = this.io = this.holdIo = null;
    this.shadows.clear();
    this.emptyComponents.clear();
    clearTimeout(this.componentTimer);
    this.componentTimer = undefined;
    this.componentWait = 400;
    clearTimeout(this.flushTimer);
    clearTimeout(this.pumpTimer);
    this.flushTimer = this.pumpTimer = undefined;
    this.queue = [];
    this.escQueue = [];
    this.escInFlight = 0;
    this.generation++;
    this.inFlight = 0;
    if (unhide) {
      this.stopEarly();
      this.ruleMo?.disconnect();
      this.ruleMo = null;
      this.popupGuard = false;
      for (const us of this.looseUnits.values()) for (const u of us.reverse()) u.undo();
      this.looseUnits.clear();
      this.firstLookDone = false;
      for (const r of this.regions.values()) {
        this.unhide(r);
        r.el.removeAttribute(DEBUG_CAND_ATTR);
        r.el.removeAttribute(DEBUG_VERDICT_ATTR);
        r.el.removeAttribute(DEBUG_SELF_ATTR);
      }
      this.regions.clear();
      this.cache.clear();
      this.overlay.destroy();
      this.revealed = false;
    }
    this.report();
  }

  private async scan(root: Element, band?: { top: number; bottom: number }, collapsed?: Set<Element>, relabelled?: Element): Promise<void> {
    if (!this.running || !this.hello) return;
    // Hidden before this scan, and more of the page has arrived in it since (nothing watched it
    // until now): looked at afresh, with all its content (round 10).
    for (const r of [...this.regions.values()]) {
      if (!r.held || !r.el.isConnected) continue;
      const now = contentOf(r.el);
      if (now.text >= r.held.text + 120 || now.links >= r.held.links + 2) this.forget(r);
      r.held = undefined;
    }
    setPageLanguage(document.documentElement.lang || document.querySelector('meta[http-equiv="content-language" i]')?.getAttribute('content') || '');
    this.scanning++;
    this.report();
    const gen = this.generation;
    const t0 = performance.now();
    let found: Found[] = [];
    const opts = {
      sliceMs: compactReplacement(root, collapsed) ? 1e9 : SLICE_MS,
      isKnown: (el: Element) => this.regions.has(el),
      cancelled: () => !this.running || gen !== this.generation,
      trace: this.hello.debug ? (el: Element, why: string) => el.setAttribute('data-winnow-why', why) : undefined,
      band,
      onShadow: (sr: ShadowRoot) => this.watchShadow(sr),
      onEmptyComponent: (el: Element) => this.awaitComponent(el),
    };
    try {
      // A big page's first scan looks at what is on screen first, so the first hide does not
      // wait for discovery of the whole document; the full pass then picks up the rest.
      if (root === document.body && !this.firstLookDone && document.getElementsByTagName('*').length > FIRST_LOOK_ELEMENTS) {
        this.firstLookDone = true;
        const near = await discover(root, { ...opts, band: { top: -innerHeight * 0.25, bottom: innerHeight * 1.25 } });
        if (!this.running || gen !== this.generation) return;
        this.track(near, collapsed);
      }
      found = await discover(root, opts);
    } finally {
      this.scanning--;
    }
    if (!this.running || gen !== this.generation) return;
    if (this.hello.debug) console.debug(`[winnow] discovery found ${found.length} regions in ${Math.round(performance.now() - t0)} ms (sliced)`);
    this.track(found, collapsed, relabelled);
    this.applyUserHides();
    this.report();
  }

  /** Start tracking newly found regions (nearest the reader first when the budget is short). */
  private track(found: Found[], collapsed?: Set<Element>, relabelled?: Element): void {
    if (!this.hello) return;
    let added = 0;
    // When the live budget can't take everything, the regions nearest the reader come first.
    if (this.live() + found.length > this.hello.maxCandidates) {
      const dist = new Map(found.map((f) => [f, f.fixed ? 0 : viewportDistance(box(f.el))]));
      found.sort((a, b) => dist.get(a)! - dist.get(b)!);
    }
    for (const f of found) {
      const known = this.regions.get(f.el);
      if (known) {
        this.relabel(known, f);
        continue;
      }
      if (this.settled.has(f.el)) continue;
      // Skip regions nested inside tracked ones; a new card/labelled block absorbs tracked regions inside it.
      if (this.overlapsTracked(f.el)) {
        if (this.hello.debug) f.el.setAttribute('data-winnow-why', 'inside a tracked region');
        continue;
      }
      const inner: Region[] = [];
      for (const r of this.regions.values()) if (f.composed ? composedContains(f.el, r.el) : f.el.contains(r.el)) inner.push(r);
      if (inner.length) {
        const unit = !!f.list || f.kind === 'card' || f.kind === 'odd-card' || f.kind === 'labelled';
        if (!unit) {
          if (this.hello.debug) f.el.setAttribute('data-winnow-why', 'holds tracked regions');
          continue;
        }
        // A labelled unit already tracked inside stays the region: a row or list found later
        // around it is not one unit with it (discovery's dedupe applies the same rule).
        if (inner.some((r) => r.found.labelUnit || (r.early && r.hidden !== 'no'))) {
          if (this.hello.debug) f.el.setAttribute('data-winnow-why', 'holds a tracked labelled unit');
          continue;
        }
        // A later pass can find a list around an advert that has already gone.
        // Its zero-sized frame no longer takes part in discovery's containment
        // checks. Keep it separate when the list also contains site content.
        const hiddenFrames = inner.filter((r) => r.hidden !== 'no' && r.desc?.frame);
        if (hiddenFrames.length && siteBeside(f.el, hiddenFrames.map((r) => r.el))) continue;
        for (const r of inner) this.forget(r);
      }
      // Live budget: regions that left the page free their place, and so do settled ones far
      // from the reader (M3). Hidden regions stay tracked (up to a hard cap) so they stay hidden.
      if ((this.live() >= this.hello.maxCandidates && !this.evictFar()) || this.regions.size >= this.hello.maxCandidates * HIDDEN_CAP) {
        this.setLimited();
        break;
      }
      // When a new site control splits a previously collapsed banner, the
      // adjacent picture need not flash while its model reply is pending.
      // A recycled paid card has no space to reserve. Only carry its
      // geometry through this discovery pass. Recheck the new disclosure,
      // boundary, keep rules and classifier just as on first discovery.
      const recycled = collapsed?.has(f.el) === true;
      if (this.hello.run.auto && !this.hello.highlightOnly && f.label?.el &&
          (recycled || relabelled === f.el || (f.el.matches('a[href]') && f.label.el === adjacentCaption(f.el))) &&
          this.earlyHide(f, false, recycled)) {
        added++;
        continue;
      }
      const r: Region = { el: f.el, found: f, status: 'new', sig: '', hidden: 'no', userKeep: false, queuedAt: 0, attempts: 0 };
      this.regions.set(f.el, r);
      if (this.hello.debug) f.el.setAttribute(DEBUG_CAND_ATTR, f.kind);
      this.enqueue(r);
      added++;
    }
    if (added) this.pump();
  }

  /**
   * A tracked region found again with a disclosure label of its own (a result card first found
   * as one of a list, whose "Sponsored" label a later pass reached): judged again as labelled.
   */
  private relabel(r: Region, f: Found): void {
    if (!f.label || !f.labelUnit || r.found.labelUnit || r.userKeep || r.userHide) return;
    r.found = { ...r.found, kind: 'labelled', label: f.label, labelUnit: true, unitTrace: f.unitTrace ?? r.found.unitTrace };
    if (r.status === 'queued' || r.status === 'sent' || r.status === 'new') return; // judged with the label when its turn comes
    this.unhide(r);
    r.verdict = undefined;
    r.decision = undefined;
    r.skip = undefined;
    r.attempts = 0;
    r.status = 'new';
    this.enqueue(r);
    this.schedulePump();
  }

  /** Regions that count against the live budget: in flight or judged and shown. */
  private live(): number {
    let n = 0;
    for (const r of this.regions.values()) if (r.hidden === 'no') n++;
    return n;
  }

  /**
   * Free the live budget: judged regions that were kept (not ads) and sit more than
   * LIMITED_REACH screens from the viewport are dropped and not proposed again. Returns whether any went.
   */
  private evictFar(): boolean {
    const far = LIMITED_REACH * innerHeight;
    let n = 0;
    for (const r of [...this.regions.values()]) {
      if (r.status !== 'judged' || r.hidden !== 'no' || r.userKeep || r.found.fixed) continue;
      if (viewportDistance(box(r.el)) <= far) continue;
      this.settled.add(r.el);
      this.forget(r);
      n++;
    }
    return n > 0;
  }

  /**
   * The budget is full: from now on, scrolling a screen or more rescans so that what the reader
   * reaches is still found (a long static page has no mutations to trigger a scan).
   */
  private setLimited(): void {
    this.limited = true;
    if (this.onLimitedScroll) return;
    let lastY = scrollY;
    let t: ReturnType<typeof setTimeout> | undefined;
    // Scroll speed (px/ms, smoothed, signed), so a rescan looks further ahead the faster the
    // reader moves: a rescan of a long feed of heavy cards takes up to a second, and at four
    // screens a second the reader overtook a fixed four-screen band before its ads were found
    // (round 7, M3 with real recommendation cards).
    let v = 0;
    let vY = scrollY;
    let vT = performance.now();
    let scanMs = 0;
    const fire = () => {
      t = undefined;
      if (!this.running) return;
      // One rescan at a time: on a page of thousands of candidates a whole-page scan per
      // screen scrolled would never let the page breathe. A rescan due while another runs
      // waits for it (round 7: dropped, it was never retried when the scroll stopped, and the
      // last advert of a long feed stayed unfound).
      if (this.scanning > 0) {
        t = setTimeout(fire, 150);
        return;
      }
      lastY = scrollY;
      this.evictFar();
      // Only near the reader: the budget is full, so what lies farther than this would be
      // evicted again anyway, and a walk of the whole page per screen scrolled kept a
      // 20,000-element link farm's main thread busy enough to delay frames (r6 item 3).
      // Up to 1.5 s of travel ahead at the current speed, at most eight more screens.
      // The lead is twice the last rescan's own time when that is longer (a busy machine
      // scans slower, and the reader keeps moving meanwhile), between 1.5 and 4 s.
      const lead = Math.min(4000, Math.max(SCROLL_LEAD_MS, 2 * scanMs));
      const ahead = Math.min(8 * innerHeight, Math.abs(v) * lead);
      const s0 = performance.now();
      void this.scan(document.body, { top: -innerHeight - (v < 0 ? ahead : 0), bottom: innerHeight * LIMITED_REACH + (v > 0 ? ahead : 0) }).then(() => {
        scanMs = performance.now() - s0;
      });
    };
    this.onLimitedScroll = () => {
      const now = performance.now();
      const dt = now - vT;
      if (dt >= 16) {
        const inst = (scrollY - vY) / dt;
        // A pause of a second or more starts again from rest.
        v = dt > 1000 ? inst : 0.6 * v + 0.4 * inst;
        vY = scrollY;
        vT = now;
      }
      if (t || Math.abs(scrollY - lastY) < innerHeight) return;
      t = setTimeout(fire, 150);
    };
    addEventListener('scroll', this.onLimitedScroll, { passive: true });
  }

  private forget(r: Region): void {
    this.unhide(r);
    this.regions.delete(r.el);
    this.io?.unobserve(r.el);
    this.queue = this.queue.filter((q) => q !== r);
    r.el.removeAttribute(DEBUG_CAND_ATTR);
    r.el.removeAttribute(DEBUG_VERDICT_ATTR);
    r.el.removeAttribute(DEBUG_SELF_ATTR);
    r.status = 'judged'; // a late answer for it is ignored (regions.get(el) !== r)
  }

  private overlapsTracked(el: Element): boolean {
    for (let p = composedParent(el); p; p = composedParent(p)) if (this.regions.has(p)) return true;
    return false;
  }

  /** Near-viewport regions go straight to the queue; far ones wait for the IntersectionObserver. */
  private enqueue(r: Region): void {
    const dist = viewportDistance(box(r.el));
    // The built-in model scores a region in well under a millisecond, so every region is queued
    // (nearest first; the pump works in short slices). Waiting for the reader to scroll left
    // paid units unjudged on pages that lock scrolling behind a consent or sign-in wall.
    if (this.hello?.backend === 'builtin' || dist <= viewport().h * NEAR_PX || r.found.fixed) {
      r.status = 'queued';
      r.queuedAt = performance.now();
      this.queue.push(r);
    } else {
      r.status = 'new';
      this.io?.observe(r.el);
    }
  }

  /** Pump soon, coalescing bursts (scrolling fires many IntersectionObserver entries). */
  private schedulePump(delay = COALESCE_MS): void {
    if (this.pumpTimer) return;
    this.pumpTimer = setTimeout(() => {
      this.pumpTimer = undefined;
      this.pump();
    }, delay);
  }

  private pumpYield = false;
  private waitTimer: ReturnType<typeof setTimeout> | undefined;
  /** A verdict has arrived on this page (a server that answers once is not "silent"). */
  private answeredOk = false;
  /** The user pressed Stop (N13): the scan ended early; what was hidden stays hidden. */
  private halted = false;
  /** A scan of the page as it is now has finished (see `again` in the report). */
  private finished = false;
  /** "Hide ads" arrived before the page had a body: the scan starts when it does (N14). */
  private startPending = false;

  private fatal(): boolean {
    return !!this.errorCode && (FATAL.has(this.errorCode) || (this.errorCode === 'timeout' && !this.answeredOk));
  }

  private pump(): void {
    // Only fatal errors (server unreachable, key refused…) stop the queue; a region that timed
    // out or got a bad answer never holds up the rest of the page.
    if (!this.running || !this.queue.length || !this.hello || this.fatal()) return;
    // Slow start: until the first answer on this page, one region at a time. A local server
    // shares one GPU between parallel requests, so four at once all finish late; one alone
    // comes back in a fraction of the time, which is what the first hide waits for.
    const builtin = this.hello.backend === 'builtin';
    const cap = builtin ? MAX_IN_FLIGHT : this.answered ? MAX_IN_FLIGHT : 1;
    const group = builtin ? BUILTIN_GROUP : this.answered ? GROUP : 1;
    if (this.inFlight >= cap) return;
    // Answers arrive as ordinary tasks and each one starts a slice here; when a frame is
    // already overdue, wait for it first (r6 item 3: answer-driven slices back to back held
    // frames for ~100 ms on the link farm).
    if (this.pumpYield) return;
    if (frameDue()) {
      this.pumpYield = true;
      void yieldToMain().then(() => {
        this.pumpYield = false;
        this.pump();
      });
      return;
    }
    // Nearest to the viewport first.
    this.queue = this.queue.filter((r) => r.el.isConnected && this.regions.get(r.el) === r && r.status === 'queued');
    const scored = this.queue.map((r) => ({ r, d: r.found.fixed ? 0 : viewportDistance(box(r.el)) }));
    scored.sort((a, b) => a.d - b.d);
    const ordered = scored.map((s) => s.r);
    // Describing a region reads layout and text; on dense pages hundreds can be queued at once.
    // Work in short slices and let the page paint in between (yieldToMain forces a frame if
    // one is overdue), so a scan never shows up as a stutter.
    const sliceEnd = performance.now() + PUMP_SLICE_MS;
    let outOfTime = false;
    const later: Region[] = [];
    while (this.inFlight < cap && ordered.length && !outOfTime) {
      const batch: Region[] = [];
      while (batch.length < group && ordered.length) {
        if (performance.now() > sliceEnd) {
          outOfTime = true;
          break;
        }
        const r = ordered.shift()!;
        if (r.keepDesc && r.desc && r.hidden !== 'no') {
          // Judged again while hidden (a frame's report changed): the kept description stands.
          r.keepDesc = false;
          r.sig = signature(r.desc);
          r.shape ??= elementShape(r.el);
        } else {
          r.keepDesc = false;
          r.desc = describe(r.found);
          r.sig = signature(r.desc);
          r.shape = elementShape(r.el);
        }
        // The user said "Not an ad" here before: never ask a model, never hide.
        if (correctedPictureOrSlot(this.hello.userRules, r.el, r.sig, r.shape)) {
          r.status = 'judged';
          r.userKeep = true;
          r.skip = { action: 'keep', rule: 'user', reason: 'you marked this “Not an ad”' };
          this.apply(r);
          continue;
        }
        const pre = precheck(r.desc, this.hello.backend, typeof __READER__ !== 'undefined' && __READER__);
        if (pre) {
          // The advert in it is to be a region of its own: let discovery look again, once.
          if (pre.rule === 'F23' && !this.splitOnce.has(r.el)) {
            this.splitOnce.add(r.el);
            this.forget(r);
            this.pendingRoots.add(r.el);
            this.flushTimer ??= setTimeout(() => this.flush(), 0);
            continue;
          }
          r.status = 'judged';
          r.verdict = undefined;
          r.skip = pre;
          this.apply(r);
          continue;
        }
        // Even a standard-sized, off-site frame can hold a publisher feed.
        // Keep it measurable until its own report arrives. This also applies
        // when the model recognises the slot before any label appears.
        if (r.hidden === 'no' && r.desc.frame && unseenFrame(r.el)) {
          r.waitFrom ??= performance.now();
          if (performance.now() - r.waitFrom < FRAME_WORD_MS) {
            later.push(r);
            continue;
          }
          // A timeout ends this pass. A later report still requeues the region.
          r.status = 'judged';
          r.verdict = undefined;
          r.skip = { action: 'keep', rule: 'F17', reason: 'frame contents not yet known' };
          this.apply(r);
          continue;
        }
        r.skip = undefined;
        const cached = builtin ? undefined : this.cache.get(verdictCacheKey(r.desc));
        if (cached) {
          r.status = 'judged';
          r.verdict = cached;
          this.apply(r);
          continue;
        }
        batch.push(r);
      }
      if (batch.length) void this.sendGroup(batch);
    }
    this.queue = later.length ? [...ordered, ...later] : ordered;
    if (later.length && !this.waitTimer)
      this.waitTimer = setTimeout(() => {
        this.waitTimer = undefined;
        this.pump();
      }, 150);
    this.mergeAdLists();
    this.refreshOverlay();
    this.report();
    if (outOfTime && ordered.length && !this.pumpYield) {
      this.pumpYield = true;
      void yieldToMain().then(() => {
        this.pumpYield = false;
        this.pump();
      });
    }
  }

  private async sendGroup(group: Region[], stage?: 'server'): Promise<void> {
    if (!this.hello) return;
    if (stage) this.escInFlight++;
    else this.inFlight++;
    const gen = this.generation;
    const batchId = ++this.batchId;
    const ids = new Map<string, Region>();
    const candidates: CandidateIn[] = group.map((r, i) => {
      const id = `c${i + 1}`;
      ids.set(id, r);
      r.status = 'sent';
      return { id, d: r.desc! };
    });
    this.report();
    const res = (await this.send({
      type: 'judge',
      docId: this.docId,
      generation: gen,
      batchId,
      batch: { candidates, context: { host: location.hostname, title: document.title.slice(0, 120), lang: document.documentElement.lang || '' } },
      stage,
    })) as JudgeResponse | undefined;
    if (gen !== this.generation || !this.running) return; // navigated: answer is stale
    if (stage) {
      this.escInFlight = Math.max(0, this.escInFlight - 1);
      this.onSecondOpinion(group, ids, res);
      return;
    }
    this.inFlight = Math.max(0, this.inFlight - 1);
    this.answered = true;
    const requeue = (r: Region) => {
      if (r.status === 'sent' && r.el.isConnected && this.regions.get(r.el) === r) {
        r.status = 'queued';
        this.queue.push(r);
      }
    };
    if (!res || !res.ok) {
      const code: BackendErrorCode = res && !res.ok ? res.error : 'server-error';
      if (res && !res.ok && res.stale) {
        for (const r of group) requeue(r);
        this.schedulePump(400);
        return;
      }
      const message = res && !res.ok ? res.message : 'No answer from the extension';
      for (const r of group) this.failRegion(r, code, message);
      this.afterAnswers();
      return;
    }
    const now = performance.now();
    for (const [id, r] of ids) {
      if (r.status !== 'sent' || this.regions.get(r.el) !== r) continue; // changed meanwhile
      if (!r.el.isConnected) continue;
      const err = res.errors?.[id];
      const v = res.verdicts[id];
      if (err || !v) {
        this.failRegion(r, err?.code ?? 'bad-output', err?.message ?? 'No verdict for this page part');
        continue;
      }
      // Region content changed while the model was thinking? Re-judge instead.
      // (A hidden region can't be measured: judged again while hidden, its kept description stands.)
      const nowSig = r.hidden !== 'no' ? r.sig : signature(describe(r.found));
      if (nowSig !== r.sig || r.selfStale) {
        r.selfStale = false;
        r.status = 'new';
        r.attempts = 0;
        this.enqueue(r);
        continue;
      }
      r.verdict = v;
      this.answeredOk = true;
      r.logId = res.logIds[id];
      r.status = 'judged';
      r.lastError = undefined;
      if (this.hello.backend !== 'builtin') this.cache.set(verdictCacheKey(r.desc!), v);
      this.apply(r);
      if (res.escalate?.includes(id) && !r.escalated) {
        r.escalated = 'queued';
        this.escQueue.push(r);
      }
      if (r.queuedAt) {
        const ms = now - r.queuedAt;
        this.latencies.push(ms);
        if (this.latencies.length > 200) this.latencies.splice(0, this.latencies.length - 200);
        this.latencyLog.push(ms);
        if (this.latencyLog.length > 500) this.latencyLog.splice(0, this.latencyLog.length - 500);
      }
    }
    // A success clears a transient error, but not the report of a region that gave up for good.
    if (!Object.keys(res.errors ?? {}).length && ![...this.regions.values()].some((x) => x.status === 'failed')) {
      this.error = undefined;
      this.errorCode = undefined;
    }
    if (this.hello.debug) {
      console.debug(`[winnow] batch ${batchId}: ${group.length} regions, model ${Math.round(res.ms)} ms`);
      document.documentElement.setAttribute('data-winnow-latency', JSON.stringify(this.latencyLog.map(Math.round)));
    }
    this.afterAnswers();
  }

  /**
   * One region's request failed. Fatal errors (server unreachable, key refused, model
   * missing) stop the scan until the user retries. Others are retried once, then the
   * region is marked failed and stays visible; the rest of the page carries on.
   */
  private failRegion(r: Region, code: BackendErrorCode, message: string): void {
    if (r.status !== 'sent' || this.regions.get(r.el) !== r) return;
    // Round 8 (N13): a server that accepts the request and never answers is reported after one
    // deadline, not after every region has waited out its own: the first time-out before any
    // answer on this page stops the scan like a fatal error (Scan again starts it once more).
    if (FATAL.has(code) || (code === 'timeout' && !this.answeredOk)) {
      r.status = 'queued';
      this.queue.push(r);
      this.error = message;
      this.errorCode = code;
      return;
    }
    r.attempts++;
    r.lastError = message;
    r.lastCode = code;
    if (r.attempts < MAX_ATTEMPTS && r.el.isConnected) {
      r.status = 'queued';
      this.queue.push(r);
      return;
    }
    r.status = 'failed';
    this.error = message;
    this.errorCode = code;
  }

  /**
   * Hybrid: the model server's answer for regions the built-in model was unsure about. A
   * failure only means the region stays as the built-in model left it (visible).
   */
  private onSecondOpinion(group: Region[], ids: Map<string, Region>, res: JudgeResponse | undefined): void {
    for (const [id, r] of ids) {
      r.escalated = 'done';
      if (this.regions.get(r.el) !== r || !r.el.isConnected || !res || !res.ok) continue;
      const v = res.verdicts[id];
      if (!v || r.userKeep) continue;
      if (signature(describe(r.found)) !== r.sig) continue;
      r.verdict = { ...v, source: 'server' };
      if (res.logIds[id]) r.logId = res.logIds[id];
      this.apply(r);
    }
    void group;
    this.afterAnswers();
  }

  /** Hybrid: send queued second-opinion requests, nearest first, a couple at a time. */
  private pumpEscalated(): void {
    if (!this.running || !this.escQueue.length || !this.hello?.hybrid) return;
    this.escQueue = this.escQueue.filter((r) => r.el.isConnected && this.regions.get(r.el) === r && r.escalated === 'queued' && !r.userKeep);
    this.escQueue.sort((a, b) => (a.found.fixed ? 0 : viewportDistance(box(a.el))) - (b.found.fixed ? 0 : viewportDistance(box(b.el))));
    while (this.escInFlight < SERVER_IN_FLIGHT && this.escQueue.length) {
      const r = this.escQueue.shift()!;
      r.escalated = 'sent';
      void this.sendGroup([r], 'server');
    }
  }

  private afterAnswers(): void {
    this.mergeAdLists();
    this.refreshOverlay();
    this.report();
    if (this.fatal()) return;
    // Retries wait a moment; fresh work goes at once.
    const retrying = this.queue.some((r) => r.attempts > 0);
    if (retrying) this.schedulePump(1200);
    else this.pump();
    this.pumpEscalated();
  }

  // ---------------------------------------------------------------- verdicts

  /** Lists whose block is too large to hide as one, by how many parts they had then. */
  private readonly unmerged = new WeakMap<Element, number>();

  /**
   * When every item of a list is an ad (a sponsored-links widget), hide the widget as
   * one region — including its heading/disclosure — instead of item by item.
   * Code picks the wrapper; it never grows past forms, other content or ~160 chars of extra text.
   */
  private mergeAdLists(): void {
    const byList = new Map<Element, Region[]>();
    for (const r of this.regions.values()) {
      const list = r.found.list;
      if (!list || r.el.parentElement !== list) continue;
      const arr = byList.get(list) ?? [];
      arr.push(r);
      byList.set(list, arr);
    }
    // Round 7: a slider of labelled tiles (a recommendation rail showing one tile at a time):
    // the shown tile is a hidden labelled unit, and every other tile is a look-alike scrolled
    // out of the slider's view that carries the same disclosure word.
    for (const r of this.regions.values()) {
      const list = r.slider;
      if (!list || list !== r.el.parentElement || byList.has(list)) continue;
      if (r.status !== 'judged' || !this.shouldHide(r)) continue;
      byList.set(list, [r]);
    }
    for (const [list, members] of byList) {
      if (!list.isConnected || this.regions.has(list)) continue;
      // A slider's shown tile decides for the list: its look-alikes were checked when it was hidden,
      // and while transparent or scrolled away their own labels cannot be read.
      const lead = members.find((m) => m.slider === list && m.status === 'judged' && this.shouldHide(m));
      const slider = !!lead;
      if (members.length < 2 && !slider) continue;
      if (!slider && !members.every((m) => m.status === 'judged' && this.shouldHide(m))) continue;
      // Keep each verdict, log ID and slot available to review. A slider's
      // unseen copies still belong to the single displayed placement.
      if (!slider && members.every(reviewPicture)) continue;
      const deciders = lead ? [lead] : members;
      // An item this page already hid counts as one of the list's items, though it has no height
      // now (N10): answers come in time-sliced batches, and a widget whose items were answered
      // in two batches was otherwise never merged, so one load counted it once and the next six times.
      const kids = [...list.children].filter((c) => !['SCRIPT', 'STYLE', 'TEMPLATE'].includes(c.tagName) && (box(c).h > 0 || (this.regions.get(c)?.hidden ?? 'no') !== 'no'));
      if (!slider && (kids.length !== members.length || siteBeside(list, members.map(m => m.el)))) continue;
      let target: Element = list;
      // Up to three levels that add a little (a heading, a caption, a slider's arrows and dots);
      // a wrapper that holds nothing but the box below it is the same box and does not count
      // (round 7: a recommendation grid sits in four such wrappers), up to eight levels in all.
      for (let i = 0, steps = 0; i < 3 && steps < 8; steps++) {
        const p = target.parentElement;
        if (!p || p === document.body || p.tagName === 'MAIN' || p.childElementCount > (lead ? 8 : 4)) break; // a slider sits among its arrows and dots
        const extra = solid(p) - solid(target);
        if (extra > 160 || this.regions.has(p)) break;
        if (protectedReason(p, box(p))) break;
        // A row can end with a genuine caption, but it can also share a
        // wrapper with the site's share links, newsletter or comments button.
        if (siteBeside(p, [target]) && !rowHeadingOnly(p, target) &&
            !(slider && paidSliderSurround(p, target))) break;
        if (!(p.childElementCount === 1 && extra === 0)) i++;
        target = p;
      }
      if (protectedReason(target, box(target))) continue;
      // Measured with its hidden parts in place, as it will be once they are released: a block too
      // large to hide used to bring every part back, and was still counted as hidden (round 10).
      if (this.unmerged.get(list) === members.length) continue;
      // Parts hidden by an inline style count too (the page's own `display: … !important`): left
      // out, the block measured small, was taken as one, and then refused with every part shown.
      const tooMuch = this.asShown(members.filter((m) => m.hidden !== 'no'), () => protectedReason(target, box(target)));
      if (tooMuch) {
        this.unmerged.set(list, members.length);
        continue;
      }
      const p = Math.min(...deciders.map((m) => m.verdict!.p));
      const logIds = deciders.flatMap((m) => m.logIds ?? (m.logId ? [m.logId] : []));
      const queuedAt = Math.min(...deciders.map((m) => m.queuedAt || Infinity));
      const reason = deciders[0]!.decision?.reason ?? 'every item is an ad';
      // Counted per unit: a slider's other tiles are copies of the shown one, so it is one.
      const units = lead ? [lead] : members;
      const merged = { units: units.length, empty: units.filter((m) => !m.userHide && isEmptySlot(m.el, m.desc?.label?.text)).length };
      // All of it happens in one task, and the block is hidden at its end, not in a later batch:
      // the parts already hidden are never drawn again in between (round 10, G15).
      const gone = members.some((m) => m.hidden === 'hide') && !members.some((m) => m.hidden === 'hold');
      for (const m of members) this.forget(m);
      const r: Region = {
        merged,
        el: target,
        found: { el: target, kind: 'labelled', fixed: false },
        status: 'judged',
        sig: '',
        verdict: { verdict: 'ad', p },
        fixedDecision: { action: 'hide', rule: 'merged', reason: `widget: ${reason}` },
        logIds,
        hidden: 'no',
        userKeep: false,
        queuedAt: Number.isFinite(queuedAt) ? queuedAt : 0,
        attempts: 0,
      };
      r.sig = signature(describe(r.found));
      this.regions.set(target, r);
      if (this.hello?.debug) target.setAttribute(DEBUG_CAND_ATTR, 'merged-list');
      const was = this.collapseNow;
      this.collapseNow ||= gone;
      this.apply(r);
      this.collapseNow = was;
      if (gone && r.hidden === 'hide' && !this.revealed) {
        this.collapseQueue.delete(r);
        r.el.setAttribute(STATE_ATTR, 'hide');
        this.enforce(r);
        this.watchTamper(r);
        this.scheduleGroups();
      }
    }
  }

  private decisionOf(r: Region): Decision | undefined {
    if (!this.hello) return undefined;
    if (r.skip) return r.skip;
    if (!r.verdict) return undefined;
    if (r.fixedDecision) return r.fixedDecision;
    if (!r.desc) r.desc = describe(r.found);
    return decide(r.desc, r.verdict, this.hello.threshold);
  }

  /**
   * Hidden by the early pass on its own label and not answered yet. Hidden is hidden: it is
   * counted, listed and can be shown like any other (round 9, F5).
   */
  private pendingHide(r: Region): boolean {
    return !!r.early && !r.verdict && !r.skip && !r.userKeep && r.hidden !== 'no' && !this.hello?.highlightOnly;
  }

  private isHiding(r: Region): boolean {
    return this.shouldHide(r) || this.pendingHide(r);
  }

  private shouldHide(r: Region): boolean {
    if (!this.hello || !r.verdict || r.userKeep) return false;
    return r.decision?.action === 'hide';
  }

  /**
   * Round 7: a card whose label the gate scored just under its cut goes with its look-alike
   * siblings when at least two of them, with the same label word, were hidden on that label
   * (a row of "SPONSORED" partner cards where one card's position nudged its score down).
   */
  private lookalikeLift(r: Region): void {
    const f = r.desc?.facts;
    const word = f?.gateLabel?.text?.trim().toLowerCase();
    if (!word || f?.labelDrop !== 'gate' || f.gate === undefined || f.gate < GATE_AD_AT - LIFT_MARGIN || r.fixedDecision || r.userKeep) return;
    // Only the guard that the dropped label itself caused ("unlabelled item among labelled ones")
    // gives way; every other guard still stands.
    if (r.skip && r.skip.rule !== 'F6') return;
    if (!r.skip && !r.verdict) return;
    const p = r.el.parentElement;
    if (!p) return;
    let same = 0;
    for (const c of p.children) {
      if (c === r.el || c.tagName !== r.el.tagName || c.className !== r.el.className) continue;
      const o = this.regions.get(c);
      if (o && o.decision?.action === 'hide' && o.decision.rule === 'L1' && o.desc?.facts?.gateLabel?.text?.trim().toLowerCase() === word) same++;
    }
    if (same < 2) return;
    r.skip = undefined;
    r.verdict ??= { verdict: 'ad', p: f.gate, source: 'builtin' };
    r.fixedDecision = { action: 'hide', rule: 'L1', reason: `disclosure label “${word}”, as on ${same} look-alike cards beside it` };
  }

  private rememberOffer(r: Region): void {
    const d = r.desc;
    if (!d?.label || d.links.total !== 2 || d.links.offsite !== 2 || d.images !== 1) return;
    const [link, title] = r.el.querySelectorAll<HTMLAnchorElement>('a[href]');
    const photo = link?.querySelector('img');
    if (!photo || !title || !link || !offerHeadline(link, title)) return;
    r.pairedPhoto = {link, href: link.href, photo, src: photo.currentSrc || photo.src};
  }

  private apply(r: Region): void {
    if (!this.hello) return;
    this.lookalikeLift(r);
    r.decision = this.decisionOf(r);
    // A card hidden on its label: look-alike siblings just under the gate's cut go with it.
    if (r.decision?.action === 'hide' && r.decision.rule === 'L1' && r.el.parentElement) {
      for (const c of r.el.parentElement.children) {
        const o = c !== r.el ? this.regions.get(c) : undefined;
        if (o && o.status === 'judged' && o.decision?.action !== 'hide' && !o.fixedDecision) {
          this.lookalikeLift(o);
          if (o.fixedDecision) this.apply(o);
        }
      }
    }
    if (this.hello.debug && r.skip) r.el.setAttribute(DEBUG_VERDICT_ATTR, `skip:${r.skip.rule}`);
    // Debug builds and tests: the frame self-report this region was described (and judged) with.
    if (this.hello.debug && r.desc?.frame?.self) r.el.setAttribute(DEBUG_SELF_ATTR, JSON.stringify(r.desc.frame.self));
    if (this.hello.debug && r.verdict) {
      r.el.setAttribute(DEBUG_VERDICT_ATTR, `${r.decision?.action === 'hide' ? 'ad' : r.decision?.action === 'unsure' ? 'unsure' : r.verdict.verdict}:${r.verdict.p.toFixed(2)}`);
      // Time from navigation start to the first hide decision (debug builds of the eval read it).
      if (r.decision?.action === 'hide' && !document.documentElement.hasAttribute('data-winnow-first-hide')) {
        document.documentElement.setAttribute('data-winnow-first-hide', String(Math.round(performance.now())));
      }
    }
    const hide = this.shouldHide(r) && !this.hello.highlightOnly;
    // Before anything moves: is this the one shown tile of a slider of labelled tiles?
    if (hide && r.hidden === 'no' && !r.slider && r.desc?.facts?.labelUnit && r.desc.label && r.el.parentElement && sliderOfLabelled(r.el.parentElement, r.el, r.desc.label.text)) r.slider = r.el.parentElement;
    if (!hide) {
      if (r.early && r.hidden !== 'no') this.earlyStats.undone++;
      this.unhide(r);
      if (this.hello.highlightOnly && r.decision && r.decision.action !== 'keep' && !r.userKeep) r.el.setAttribute(STATE_ATTR, 'mark');
      return;
    }
    // Last-moment protection: focus may have moved inside since discovery. Something the
    // user picked with "Hide this" is hidden whatever it contains (a player, a form…): they
    // chose it, and the count and the stored rule must match the page. Only the page root
    // and Winnow's own UI stay out of reach.
    const why = protectedReason(r.el, box(r.el), r.found.fixed, !!r.desc?.facts?.labelUnit, r.found.label?.el ?? null);
    if (why && (r.fixedDecision?.rule !== 'user' || why === 'page root' || why === 'own ui')) {
      this.unhide(r);
      return;
    }
    if (this.revealed) {
      if (this.reviewed.has(r)) return;
      r.el.setAttribute(STATE_ATTR, 'reveal');
      r.hidden = 'hold';
      return;
    }
    // A stationary reader may already be partway down the first screen.
    // Close small gaps during initial layout, preserving space for
    // disruptive moves and late frames. Manual runs collapse immediately.
    const fixed = r.found.fixed || ((r.hidden === 'no' || r.guess) &&
      !!r.desc?.frame && !r.userHide && fixedFrameBar(r.el));
    const guess = r.decision?.rule === 'L4' && !!r.desc?.frame?.self?.early;
    const lateFrame = (r.hidden === 'no' || r.guess) && !!r.desc?.frame && !fixed && !r.userHide && !this.userRun &&
      !this.engaged && !this.collapseNow && performance.now() - this.navigatedAt >= ROUTER_SCROLL_MS &&
      deferFrameCollapse(r.el, !guess && !this.pointerDown && !r.lost);
    if (r.guess && !guess) {
      // The settled report agrees: the blanked space closes now, unless the reader has started.
      r.guess = false;
      if (r.hidden === 'hold' && !lateFrame && (!this.engaged || this.userRun) && !this.pointerDown) {
        this.collapse(r);
      } else if (r.hidden === 'hold') {
        // Looked at afresh: out of view, it closes when the scroll rests.
        this.holdIo?.unobserve(r.el);
        this.holdIo?.observe(r.el);
      }
      return;
    }
    // Early hides bypass the normal collapse queue. Their caption can now
    // be removed even on pages where no other hide schedules a group pass.
    if (r.hidden === 'hide' && r.early) this.scheduleGroups();
    if (!r.copy && (r.merged || (r.desc?.label && r.desc.links.offsite && r.desc.links.offsite === r.desc.links.total && r.desc.text.length >= 24))) {
      r.copy = rowCopy(r.el);
    }
    if (r.hidden !== 'no' || r.lost) return;
    const b = box(r.el);
    const visible = !fixed && b.y < innerHeight && b.y + b.h > 0;
    // Automatic runs don't yank content from under the reader: a visible region keeps its
    // space and collapses once it scrolls away. After "Hide ads" the user expects the page
    // to change, so it collapses at once (unless a mouse button is down: then on release).
    // Early automatic hides can close a gap before reading begins.
    this.rememberOffer(r);
    r.guess = guess;
    const reserve = visible && !this.collapseNow && (this.pointerDown ||
      (!this.userRun && (this.engaged || lateFrame || (!r.userHide &&
        (isActionCard(r.desc?.facts) || (!this.freshView && paintedStoryPicture(r.el, r.desc, b)))))));
    r.hidden = guess || reserve ? 'hold' : 'hide';
    // A region out of view collapses with others in one write a moment later: each collapse
    // makes the browser lay the whole page out again, and on a page with thousands of
    // elements one layout per hide is what stutters (m5). What is in view goes at once.
    if (r.hidden === 'hide' && !visible && !fixed) {
      this.collapseQueue.add(r);
      if (!this.collapseTimer) this.collapseTimer = setTimeout(() => this.flushCollapses(), COLLAPSE_BATCH_MS);
      // A fast scroll can bring a queued region into view before the batch is written: then
      // the batch goes at the next frame (round 7, M3 on a feed of tall real cards).
      if (!this.collapseOnScroll) {
        this.collapseOnScroll = () => {
          if (!this.collapseQueue.size || this.collapseFrame) return;
          this.collapseFrame = requestAnimationFrame(() => {
            this.collapseFrame = 0;
            if (this.collapseTimer) clearTimeout(this.collapseTimer);
            this.flushCollapses(true);
          });
        };
        addEventListener('scroll', this.collapseOnScroll, { passive: true });
      }
      return;
    }
    // In view: written at the end of the current task, together with the other regions of the
    // same answer, so reading one region's box never follows writing another's (each such
    // read forces a full layout).
    this.writeQueue.add(r);
    if (!this.writeScheduled) {
      this.writeScheduled = true;
      queueMicrotask(() => this.flushWrites());
    }
  }

  private flushWrites(): void {
    this.writeScheduled = false;
    const rs = [...this.writeQueue].filter((r) => r.hidden !== 'no' && r.el.isConnected && this.regions.get(r.el) === r && !this.revealed);
    this.writeQueue.clear();
    for (const r of rs) {
      r.el.setAttribute(STATE_ATTR, r.hidden);
      if (r.hidden === 'hold') {
        this.holdIo?.observe(r.el);
      }
    }
    for (const r of rs) {
      this.enforce(r);
      this.watchTamper(r);
    }
    // A wrapper an in-view hide leaves empty goes in the same frame (no second shift later).
    if (rs.some((r) => r.hidden === 'hide')) this.updateGroups();
    else if (rs.length) this.scheduleGroups();
  }

  /** Apply queued out-of-view collapses in one go: all writes first, then the checks that read. */
  private flushCollapses(scrolling = false): void {
    this.collapseTimer = undefined;
    const rs = [...this.collapseQueue].filter((r) => r.hidden === 'hide' && r.el.isConnected && this.regions.get(r.el) === r && !this.revealed);
    this.collapseQueue.clear();
    // Reads first: a region the reader scrolled to meanwhile keeps its space (as any hide in view does).
    const bounds = rs.map((r) => box(r.el));
    const now = performance.now();
    const written: Region[] = [];
    rs.forEach((r, i) => {
      const b = bounds[i]!;
      // A refreshed frame above the viewport still shifts everything
      // below it. Use closeUnseen's scroll compensation for it too.
      const above = b.h > 0 && b.y + b.h <= 0 && !!r.desc?.frame && this.engaged && !this.collapseNow;
      const inView = !this.userRun && b.y < innerHeight && (b.y + b.h > 0 || above);
      // In a short row, siblings can finish in different model batches.
      // Avoid collapsing a few tiles only to undo their hides when the
      // parent takes over. Scrolling flushes any item entering the viewport
      // immediately. Only rows still below the screen get the longer wait.
      const list = r.found.list;
      const canWait = b.y >= innerHeight ? now - (r.rowWaitStart ?? now) < 3 * COLLAPSE_BATCH_MS :
        !scrolling && r.rowWaitStart === undefined;
      if (canWait && !inView && !this.userRun &&
          this.hello?.backend === 'builtin' && list && list.childElementCount <= BUILTIN_GROUP &&
          list === r.el.parentElement && [...list.children].some(c => {
            const other = this.regions.get(c);
            return other?.found.list === list && (other.status === 'queued' || other.status === 'sent');
          })) {
        r.rowWaitStart ??= now;
        this.collapseQueue.add(r);
        return;
      }
      written.push(r);
      if (inView) r.hidden = 'hold';
      r.el.setAttribute(STATE_ATTR, r.hidden);
      if (inView) {
        this.holdIo?.observe(r.el);
      }
    });
    if (this.collapseQueue.size) this.collapseTimer = setTimeout(() => this.flushCollapses(), COLLAPSE_BATCH_MS);
    for (const r of written) {
      this.enforce(r);
      this.watchTamper(r);
    }
    if (written.length) this.scheduleGroups();
  }

  private watchTamper(r: Region): void {
    if (!this.tamperMo) {
      this.tamperMo = new MutationObserver((records) => {
        const seen = new Set<Element>();
        for (const rec of records) {
          const el = rec.target as Element;
          if (seen.has(el)) continue;
          seen.add(el);
          const reg = this.regions.get(el);
          if (!reg || reg.hidden === 'no' || reg.lost || this.revealed || this.hello?.highlightOnly) continue;
          const attrOk = el.getAttribute(STATE_ATTR) === reg.hidden;
          const cs = getComputedStyle(el);
          const styleOk = reg.unit?.preservesSize || reg.playerMask
            ? cs.visibility === 'hidden' && cs.opacity === '0' && el.hasAttribute('inert')
            : reg.hidden === 'hide' ? cs.display === 'none' : cs.visibility === 'hidden';
          if (attrOk && styleOk) continue;
          if (reg.retryAt) continue; // a re-apply is already scheduled
          reg.tamper = (reg.tamper ?? 0) + 1;
          if (reg.tamper > MAX_TAMPER) {
            // The page keeps undoing this hide. Fighting it on every mutation costs the page
            // its main thread, so re-apply after a growing pause (2 s, 4 s … 60 s) instead, and
            // tell the user (checker 5, M4: a page that won used to read "0 hidden").
            const n = reg.tamper - MAX_TAMPER;
            const delay = Math.min(60000, 1000 * 2 ** n);
            reg.retryAt = performance.now() + delay;
            setTimeout(() => {
              reg.retryAt = undefined;
              if (!this.running || this.revealed || this.regions.get(reg.el) !== reg || reg.hidden === 'no' || !reg.el.isConnected) return;
              reg.el.setAttribute(STATE_ATTR, reg.hidden);
              this.enforce(reg);
              this.report();
            }, delay);
            this.report();
            continue;
          }
          if (!attrOk) el.setAttribute(STATE_ATTR, reg.hidden);
          this.enforce(reg);
        }
      });
    }
    this.tamperMo.observe(r.el, { attributes: true, attributeFilter: [STATE_ATTR, 'style', 'class', 'hidden'] });
  }

  private collapse(r: Region): void {
    if (r.guess) return; // the frame must stay laid out to report again
    this.holdIo?.unobserve(r.el);
    if (r.restoreInline) this.unhide(r);
    r.hidden = 'hide';
    r.el.setAttribute(STATE_ATTR, 'hide');
    this.enforce(r);
    this.scheduleGroups();
  }

  /** Blocks already looked at afresh because an advert shares them with the site (F23). */
  private readonly splitOnce = new WeakSet<Element>();
  private staleGroups = new Set<Element>();

  private scheduleGroups(): void {
    if (this.groupTimer) return;
    this.groupTimer = setTimeout(() => {
      this.groupTimer = undefined;
      this.updateGroups();
    }, 250);
  }

  /**
   * Round 7: a group of items that Winnow hid one by one ("Partner content" over a row of
   * sponsored cards) would leave its heading above an empty row. When everything a wrapper
   * still shows is a short heading (no picture, frame, form or more than one link), the
   * wrapper goes too. Recomputed after every hide or unhide; "Show hidden items", highlight-only
   * mode and stopping bring the wrappers back.
   */
  private updateGroups(): void {
    this.surroundResize?.disconnect();
    this.surroundParents = new WeakSet();
    const want = new Set<Element>();
    const held = new Set<Element>();
    for (const g of this.staleGroups) if (this.groups.delete(g)) g.removeAttribute(GROUP_ATTR);
    this.staleGroups.clear();
    if (this.running && !this.revealed && !this.hello?.highlightOnly) {
      for (const r of this.regions.values()) {
        if (!r.el.isConnected) continue;
        if (r.hidden === 'hold' && !r.userHide && (r.desc?.frame || r.desc?.facts?.gateLabel?.source === 'caption')) {
          if (r.desc?.frame && r.el.parentElement?.tagName === 'DIV') this.surroundParents.add(r.el.parentElement);
          const surround = r.desc?.frame && frameSurround(r.el);
          if (surround) {
            want.add(surround);
            held.add(surround);
            // Attaching a shadow root does not notify a MutationObserver.
            // Check its host on resize and during the component discovery pass.
            this.surroundResize ??= new ResizeObserver(entries => {
              for (const {target} of entries) if (target.shadowRoot) this.releaseSurround(target);
            });
            for (const host of [surround, ...surround.children]) if (host !== r.el) {
              this.surroundResize.observe(host);
              this.awaitComponent(host);
            }
          }
          // While a banner keeps its place, its caption keeps its place too.
          const caption = adjacentCaption(r.el);
          if (caption) {
            want.add(caption);
            held.add(caption);
          }
        }
        if (r.hidden !== 'hide') continue;
        // A hidden ancestor makes its descendants measure zero. Start at the
        // outer group we already proved empty, until a mutation or unhide
        // invalidates it. Starting below it toggles the group on every pass.
        const group = this.groups.size ? r.el.parentElement?.closest(`[${GROUP_ATTR}]`) : null;
        let best: Element | null = group && this.groups.has(group) ? group : null;
        let a = (best ?? r.el).parentElement;
        for (let i = 0; a && i < 6; i++, a = a.parentElement) {
          if (want.has(a) || this.groups.has(a)) {
            best = a;
            continue;
          }
          if (a.querySelector(`[${STATE_ATTR}="hold"]`)) break; // a held space in it stays (F18)
          if (!emptiedGroup(a) && !emptyWrapper(a)) break;
          best = a;
        }
        if (best) want.add(best);
        if (!r.userHide && (r.desc?.frame || r.desc?.facts?.gateLabel?.source === 'caption')) {
          const caption = adjacentCaption(best ?? r.el);
          if (caption) want.add(caption);
        }
      }
      // Only the outermost of nested wrappers.
      for (const g of [...want]) for (let p = g.parentElement; p; p = p.parentElement) if (want.has(p)) want.delete(g);
    }
    for (const g of this.groups) if (!want.has(g)) g.removeAttribute(GROUP_ATTR);
    for (const g of want) {
      const state = held.has(g) ? 'hold' : 'hide';
      if (g.getAttribute(GROUP_ATTR) !== state) g.setAttribute(GROUP_ATTR, state);
    }
    this.groups = want;
  }

  /** If page CSS beats our stylesheet (inline !important), fall back to an inline style we can undo. */
  private enforce(r: Region): void {
    if (r.playerMask) {
      r.playerMask.fixes.concealFixed(r.el, r.playerMask.display);
      return;
    }
    if (r.unit?.preservesSize) {
      r.unit.reveal(false);
      return;
    }
    const el = r.el as HTMLElement;
    if (!el.style) return;
    const cs = getComputedStyle(el);
    const ok = r.hidden === 'hide' ? cs.display === 'none' : cs.visibility === 'hidden';
    if (ok) return;
    const prop = r.hidden === 'hide' ? 'display' : 'visibility';
    r.restoreInline = { display: el.style.getPropertyValue(prop), priority: el.style.getPropertyPriority(prop) };
    el.style.setProperty(prop, r.hidden === 'hide' ? 'none' : 'hidden', 'important');
  }

  private restoreDisplay(r: Region): void {
    r.playerMask?.fixes.undo();
    if (r.restoreInline !== undefined && r.restoreInline !== null) {
      const el = r.el as HTMLElement;
      const prop = r.hidden === 'hide' ? 'display' : 'visibility';
      if (r.restoreInline.display) el.style.setProperty(prop, r.restoreInline.display, r.restoreInline.priority);
      else el.style.removeProperty(prop);
      r.restoreInline = null;
    }
  }

  private unhide(r: Region): void {
    r.stripWatch?.disconnect();
    r.stripWatch = undefined;
    r.dismissNotice?.();
    r.dismissNotice = undefined;
    this.sideHolds.delete(r);
    if (r.unit) this.undoUnit(r);
    this.restoreDisplay(r);
    r.hidden = 'no';
    r.el.removeAttribute(STATE_ATTR);
    this.holdIo?.unobserve(r.el);
    if (this.groups.size) {
      const caption = adjacentCaption(r.el);
      if (caption && this.groups.delete(caption)) caption.removeAttribute(GROUP_ATTR);
      const group = r.el.parentElement?.closest(`[${GROUP_ATTR}]`);
      // A recycled card must have geometry when the next scan starts in
      // this same task. A deferred group release leaves the new card at
      // zero size, and a virtual list may even empty it before the timer.
      if (group && this.groups.delete(group)) {
        this.staleGroups.delete(group);
        group.removeAttribute(GROUP_ATTR);
      }
      this.scheduleGroups();
    }
  }

  private setReveal(on: boolean): void {
    const wasRevealed = this.revealed;
    this.revealed = on;
    if (on) this.reviewed = new WeakSet();
    for (const r of this.regions.values()) {
      if (this.reviewed.has(r)) continue;
      const pending = this.pendingHide(r);
      if (!(pending || this.shouldHide(r)) || this.hello?.highlightOnly) continue;
      if (on) {
        // Review temporarily restores the display, keeping the player watcher active.
        this.restoreDisplay(r);
        r.el.setAttribute(STATE_ATTR, 'reveal');
      } else if (pending) {
        this.collapse(r); // still waiting for its answer: hidden again as it was
      } else {
        r.hidden = 'no';
        r.el.removeAttribute(STATE_ATTR);
        // Turning "Show hidden items" off is the user asking for the hides back: they collapse
        // at once, as after "Hide ads".
        this.collapseNow = true;
        try {
          this.apply(r);
        } finally {
          this.collapseNow = false;
        }
      }
      r.unit?.reveal(on);
    }
    this.updateGroups();
    this.refreshOverlay();
    // Keyboard users land on the first chip, not after every link on the page (m3).
    if (on && !wasRevealed) requestAnimationFrame(() => this.overlay.focusFirst());
    this.report(true);
  }

  private refreshOverlay(): void {
    if (!this.hello) return;
    const marks: Mark[] = [];
    for (const r of this.regions.values()) {
      const pending = this.pendingHide(r);
      if (!r.el.isConnected || !(pending || (r.verdict && r.decision))) continue;
      const rule = r.decision?.rule ?? 'L1';
      if (this.hello.highlightOnly) {
        if (r.userKeep || r.decision?.action === 'keep') continue;
        const wouldHide = this.shouldHide(r);
        marks.push({
          el: r.el,
          tone: wouldHide ? 'ad' : 'unsure',
          name: itemName(r),
          // Plain words (L2): what would happen and why, not the model's numbers.
          text: wouldHide ? (r.userHide ? 'Hidden by you' : isEmptySlot(r.el, r.desc?.label?.text) ? 'Would hide: empty ad slot' : `Would hide: ${plainWhy(rule, (r.desc?.label ?? r.desc?.facts?.gateLabel)?.text)}`) : 'Not sure, left visible',
          actions: wouldHide ? [{ label: 'Not an ad', onClick: (kb) => this.correct(r, 'not-ad', kb) }] : undefined,
          avoid: r.found.label?.el ?? null,
        });
      } else if (this.revealed && !this.reviewed.has(r) && (pending || this.shouldHide(r))) {
        marks.push({
          el: r.el,
          tone: 'revealed',
          name: itemName(r),
          picture: !r.userHide && reviewPicture(r) ? r.desc?.alts[0] : undefined,
          text: r.userHide ? 'Hidden by you' : isEmptySlot(r.el, r.desc?.label?.text) ? 'Empty ad slot' : `Ad: ${plainWhy(rule, (r.desc?.label ?? r.desc?.facts?.gateLabel)?.text)}`,
          actions: [
            { label: 'Not an ad', onClick: (kb) => this.correct(r, 'not-ad', kb), primary: true },
            { label: 'Hide again', onClick: (kb) => this.hideReviewed(r, kb) },
          ],
          avoid: r.found.label?.el ?? null,
        });
      }
    }
    uniqueNames(marks);
    this.overlay.set(marks);
  }

  /** Close only this chip. Undoing a correction instead returns to the chip. */
  private hideReviewed(r: Region, keyboard: boolean): void {
    if (!this.revealed || this.regions.get(r.el) !== r || !this.isHiding(r)) return;
    this.reviewed.add(r);
    r.unit?.reveal(false);
    r.hidden = 'hide';
    r.el.setAttribute(STATE_ATTR, 'hide');
    this.enforce(r);
    if (![...this.regions.values()].some(item => item.el.isConnected && this.isHiding(item) && !this.reviewed.has(item))) {
      this.setReveal(false);
      return;
    }
    this.refreshOverlay();
    if (keyboard) this.overlay.focusFirst();
    this.report(true);
  }

  private correct(r: Region, c: 'not-ad' | 'undo', keyboard = false): void {
    if (!r.desc) r.desc = describe(r.found);
    if (!r.sig) r.sig = signature(r.desc);
    if (!r.shape || r.userHide) r.shape = elementShape(r.el);
    const ids = r.logIds ?? (r.logId ? [r.logId] : []);
    const text = correctionText(r.desc, location.hostname.replace(/^www\./, '')) || r.el.tagName.toLowerCase();
    if (c === 'not-ad') {
      r.userKeep = true;
      this.unhide(r);
      // Remembered for this site (Settings → Your corrections); a "Hide this" rule is forgotten.
      // Content alone identifies a region only when it has real text; empty ad frames from one
      // host all share a signature, so for those only the same slot (shape + path) matches.
      const sig = (r.desc.text ?? '').trim().length >= 20 ? r.sig : '';
      void this.send({ type: 'userRule', docId: this.docId, action: 'keep', rule: { sig, shape: r.shape, path: elementPath(r.el), text }, forget: r.userHide, logIds: ids, descriptor: r.desc });
      r.userHide = undefined;
      // Say what happened, with a way back, as "Hide this" does (round 7, tester in Dia).
      this.toast ??= new Toast();
      // Focus goes to Undo only when "Not an ad" was pressed from the keyboard (N3); after
      // Undo it goes back to the item's chip (N17).
      this.toast.action(`Kept. Winnow will leave this alone on ${location.hostname.replace(/^www\./, '')}.`, 'Undo', () => {
        this.correct(r, 'undo');
        this.toast?.show(this.revealed ? 'Correction removed. This item stays visible during review.' : 'The correction was removed.', 3000);
      }, 8000, keyboard, () => this.overlay.buttonFor(r.el));
    } else {
      r.el.removeAttribute(STATE_ATTR);
      r.hidden = 'hide';
      r.userKeep = false;
      // While "Show hidden items" is on, an undone "Not an ad" goes back to the revealed,
      // outlined state the other hidden items are in, not collapsed (reviewer, L8).
      if (this.revealed && !this.hello?.highlightOnly) r.el.setAttribute(STATE_ATTR, 'reveal');
      else {
        r.el.setAttribute(STATE_ATTR, 'hide');
        this.enforce(r);
      }
      this.scheduleGroups();
      void this.send({ type: 'userRule', docId: this.docId, action: 'unkeep', rule: { sig: r.sig, shape: r.shape, path: elementPath(r.el), text }, logIds: ids, descriptor: r.desc });
    }
    this.refreshOverlay();
    this.report();
  }

  // ---------------------------------------------------------------- "Hide this"

  private startPicker(): void {
    if (this.picker?.active) return;
    if (this.revealed) this.setReveal(false);
    this.picker = new Picker(
      (el, how) => this.hidePicked(el, how),
      () => void 0,
    );
    this.picker.start();
  }

  /**
   * The user picked something Winnow missed: hide it now and remember it for this site.
   * Round 8: the pick hides the picked item and nothing else. It does not start a scan (N4: in
   * Manual mode nothing else runs), and the new rule applies at once to nodes the site redraws
   * and in the site's other open tabs (N7). A pop-up goes as one unit or not at all (N1).
   */
  private hidePicked(el: Element, how: PickInfo = { keyboard: false, returnFocus: null }): void {
    // What was outlined is what goes (round 10, G2): a pop-up as a whole, or one part of it.
    const unit = how.unit ?? null;
    if (unit) el = unit.main;
    let r = this.regions.get(el);
    // Picking inside a tracked region hides the element picked, not the whole region.
    if (!r) {
      r = { el, found: { el, kind: 'picked', fixed: getComputedStyle(el).position === 'fixed' }, status: 'judged', sig: '', hidden: 'no', userKeep: false, queuedAt: 0, attempts: 0 };
      this.regions.set(el, r);
    }
    r.desc = describe(r.found);
    r.sig = signature(r.desc);
    r.shape = elementShape(el);
    r.userKeep = false;
    r.skip = undefined;
    r.status = 'judged';
    r.verdict = { verdict: 'ad', p: 1, source: 'user' };
    r.fixedDecision = { action: 'hide', rule: 'user', reason: 'you hid this' };
    r.userHide = 'pending';
    r.undone = false;
    const path = elementPath(el);
    // Named by what it is, not as an advert ("Headline: …", "Dialog: …"): the user hid it (M10).
    const strip = !unit && !how.part && isPictureStrip(el);
    const player = !unit && !how.part && !strip && isPlayerShell(el);
    const key = player && playerKey(el);
    if (key) r.shape += key;
    const text = player ? 'Floating player' : pickedName(unit ? unit.box : el, !!unit);
    const picks = r;
    const keep = () => {
      this.keepPicked(picks, { path, text, ...(strip ? { strip: true } : {}), ...(player ? { player: true } : {}), ...(unit ? { popup: true } : how.part ? { popup: false } : {}) }, how);
    };
    this.hideNow(r, player);
    if (strip || player) this.watchStrip(r, player);
    if (player && (!key || r.shape.length > 200)) {
      r.userHide = 'unsaved';
      this.toast ??= new Toast();
      r.dismissNotice = this.toast.action('Hidden for this visit. Winnow can’t recognise this player reliably on future visits.',
        'Undo', () => this.undoPicked(picks), 8000, how.keyboard, how.returnFocus);
      this.refreshOverlay();
      this.report(true);
      return;
    }
    if (!unit) return keep();
    // A pop-up (round 10, G1): the page must be shown to work without it, now and a moment later.
    // Until that is so nothing is promised or saved; if it cannot be shown, everything is put
    // back and the pick refused.
    if (!this.hideUnit(r, unit, keep, reason => this.refusePicked(picks, reason))) this.refusePicked(r);
    else {
      // A native modal has just closed. Mount the progress notice outside it.
      this.toast ??= new Toast();
      this.toast.show('Checking that the page still works…', 15000);
      this.refreshOverlay();
      this.report(true);
    }
  }

  /** A site may reuse a fixed banner or player for its own controls.
   * Watch only the element that the user picked. */
  private watchStrip(r: Region, player: boolean): void {
    const media = player ? r.el.querySelector(':scope > :is(iframe,video)') : null;
    const release = (reason?: 'requested') => {
      if (this.dead || this.regions.get(r.el) !== r || !r.userHide) return;
      const id = r.userHide;
      r.playerRequested = reason === 'requested';
      r.undone = !r.playerRequested;
      this.forget(r);
      if (id !== 'pending' && id !== 'unsaved') {
        // A deliberate reopen is for this visit. Don't warn that the
        // content changed or consume the one-time safety notice.
        if (r.playerRequested) this.skippedRules.add(id);
        else this.skipRule(id, player ? SKIP_PLAYER : SKIP_STRIP);
      }
      this.refreshOverlay();
      this.report(true);
    };
    const frame = media instanceof HTMLIFrameElement ? watchPlayerFrame(media, release, m => this.send(m)) : null;
    const watch = new MutationObserver(records => {
      if (this.dead || this.regions.get(r.el) !== r || !r.el.isConnected) return disconnect();
      // A different document or a new frame has not been picked, even
      // if its outer dimensions and the close button are identical.
      if (media && (media.parentElement !== r.el || records.some(m => m.target === media &&
          ['src', 'srcdoc', 'title', 'aria-label'].includes(m.attributeName ?? '')))) return release();
      if (!this.asShown([r], () => player ? isPlayerShell(r.el) : isPictureStrip(r.el))) release();
    });
    const disconnect = () => { watch.disconnect(); frame?.disconnect(); };
    r.stripWatch = { disconnect, onForm: player ? release : undefined, signal: frame?.signal };
    watch.observe(r.el, { ...CONTENT_MUTATIONS, attributeFilter: [...CONTENT_MUTATIONS.attributeFilter!, 'aria-hidden', 'onclick',
      'aria-pressed', 'aria-checked', 'form', 'popovertarget', 'commandfor', 'contenteditable', 'src', 'srcdoc'] });
  }

  /** The pick stands: remember it for this site and say so, with a way back. */
  private keepPicked(r: Region, rule: { path: string; text: string; strip?: true; player?: true; popup?: boolean }, how: PickInfo): void {
    if (r.undone || this.regions.get(r.el) !== r) return;
    const site = location.hostname.replace(/^www\./, '');
    const undo = () => this.undoPicked(r);
    void this.send({ type: 'userRule', docId: this.docId, action: 'hide', rule: { sig: r.sig, shape: r.shape ?? '', ...rule }, descriptor: r.desc }).then((res) => {
      const out = res as { ok?: boolean; id?: string; message?: string } | undefined;
      const id = out?.id;
      if (!id) {
        // Not saved (N12): say so. The item stays hidden on this page only.
        if (r.undone || this.regions.get(r.el) !== r) return;
        r.userHide = 'unsaved';
        this.toast ??= new Toast();
        r.dismissNotice = this.toast.action(`Hidden on this page only; it will show again next time. Winnow could not save the rule: ${out?.message ?? 'the browser refused to save it'}.`, 'Undo', undo, 10000, how.keyboard, how.returnFocus);
        return;
      }
      if (r.undone) {
        this.forgetRule(id);
        return;
      }
      r.userHide = id;
      if (r.playerRequested) this.skippedRules.add(id);
      if (rule.popup) this.provenRules.add(id);
      // The rule list this page applies is current at once (N7): a redraw of the same node is
      // hidden again in the same frame. Other tabs of the site hear it from the service worker.
      this.addLocalRule({ id, sig: r.sig, shape: r.shape ?? '', path: rule.path, ...(rule.strip ? { strip: true } : {}), ...(rule.player ? { player: true } : {}), ...(rule.popup === undefined ? {} : { popup: rule.popup }) });
    });
    this.watchRules();
    this.refreshOverlay();
    this.report(true);
    // Say what happened, with a way back. Focus goes to Undo only after a keyboard pick (N3).
    this.toast ??= new Toast();
    const what = rule.popup ? 'this pop-up' : 'this';
    const pending = r.unit && !r.unit.settled ? 'Checking that the page still works…' : undefined;
    r.dismissNotice = this.toast.action(`Hidden. Winnow will hide ${what} on ${site} for ${RULE_DAYS} days.`, 'Undo', undo, 8000, how.keyboard, how.returnFocus, pending);
  }

  private forgetRule(id: string): void {
    this.dropLocalRule(id);
    void this.send({ type: 'userRule', docId: this.docId, action: 'forget', forget: id, rule: { sig: '', shape: '', text: '' } });
  }

  /** Write a user's hide at once (not at the end of the task): what follows reads the page. */
  private hideNow(r: Region, player = false): void {
    // A replacement document in a display:none iframe may initialise
    // without layout. Keep only a recognised fixed player's dimensions.
    if (player && r.el.querySelector(':scope > iframe')) {
      r.playerMask = { fixes: new Fixes(), display: getComputedStyle(r.el).display };
      this.enforce(r);
    }
    this.apply(r);
    if (r.hidden === 'hold') this.collapse(r);
    this.flushWrites();
  }

  /**
   * After a user's hide of a pop-up (a pick or a saved rule), show that the page works without it
   * (round 10, G1; usable.ts, popupHide.ts): its dimmer and dialog go with it, what it did to the
   * page is put right, and the page is checked now, after two frames, after half a second and
   * after two. False: it plainly does not work, and everything but the pop-up itself is put back.
   */
  private hideUnit(r: Region, unit: PopupUnit, proven: () => void, failed: (reason?: PopupInteraction) => void, known = false): boolean {
    const u = new HiddenUnit(unit);
    r.unit = u;
    const c = u.free(!known);
    if (this.hello?.debug) document.documentElement.setAttribute('data-winnow-unit', JSON.stringify({ ok: c.ok, problems: c.problems.map((p) => p.kind) }));
    if (!c.ok && !onlyEarly(c)) {
      this.undoUnit(r);
      return false;
    }
    this.popupGuard = true;
    const restore = (reason?: PopupInteraction) => {
      failed(reason);
      // A failed interaction may have left focus behind a restored scrim.
      // Preserve native dialog focus and never activate a site control.
      const box = unit.box;
      if (!reason || this.dead || !u.undone || !(box instanceof HTMLElement) ||
          !box.isConnected || box.contains(document.activeElement) || box.closest('[inert]') ||
          !box.checkVisibility({ visibilityProperty: true })) return;
      const temporary = !box.hasAttribute('tabindex');
      if (temporary) box.setAttribute('tabindex', '-1');
      box.focus({ preventScroll: true });
      if (temporary) {
        const clean = () => {
          if (box.getAttribute('tabindex') === '-1') box.removeAttribute('tabindex');
        };
        if (box.matches(':focus')) box.addEventListener('blur', clean, { once: true });
        else clean();
      }
    };
    // A delegated click with ambiguous feedback may have succeeded. Leave
    // the result visible. Offer the same visit-only recovery as the toolbar,
    // including on later visits when we no longer announce a saved rule.
    const uncertain = (reason: PopupInteraction) => {
      if (this.dead || u.undone || r.unit !== u || !r.userHide || this.regions.get(r.el) !== r) return;
      this.toast ??= new Toast();
      r.dismissNotice = this.toast.action(
        'Winnow hid a pop-up. ' + checkInteraction(reason),
        'Show it again', () => {
          if (r.unit === u && !u.undone && r.userHide) this.showPopups(r.userHide);
        }, 12000, false, () => {
          // Honour native dialog focus. Otherwise keep the next Tab in the
          // restored box without triggering any of the site's actions.
          if (unit.box.contains(document.activeElement)) return null;
          for (const el of unit.box.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]')) {
            if (el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') &&
                el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return el;
          }
          return null;
        },
      );
    };
    if (known && c.ok) {
      u.settled = true;
      u.watchInput(restore, uncertain);
    } else {
      void u.watch({
        uncertain,
        proven: () => void (this.dead || proven()),
        failed: reason => {
          if (this.dead) this.unhide(r);
          else restore(reason);
        },
      }).then(() => {
        if (u.settled && !u.undone && !this.dead && r.unit === u) r.dismissNotice?.confirm();
      });
    }
    return true;
  }

  private undoUnit(r: Region): void {
    const u = r.unit;
    r.unit = undefined;
    u?.undo();
    // Units of the same rule whose pop-up the site has since drawn again (round 10).
    const id = r.userHide;
    if (!id) return;
    for (const old of (this.looseUnits.get(id) ?? []).reverse()) old.undo();
    this.looseUnits.delete(id);
  }

  /** What was changed for a pop-up whose element the site has since taken out, by rule. */
  private readonly looseUnits = new Map<string, HiddenUnit[]>();
  /** Pop-up rules already shown to leave this page working: a redraw is hidden without a new proof. */
  private readonly provenRules = new Set<string>();
  private readonly appliedHere = new Set<string>();

  private keepLoose(r: Region): void {
    if (!r.unit || !r.userHide) return;
    r.unit.stopInputCheck();
    const all = this.looseUnits.get(r.userHide) ?? [];
    all.push(r.unit);
    this.looseUnits.set(r.userHide, all);
    r.unit = undefined;
  }

  /** The pick would leave the page dimmed or unable to scroll: put everything back and say so. */
  private refusePicked(r: Region, reason?: PopupInteraction): void {
    const id = r.userHide && r.userHide !== 'pending' && r.userHide !== 'unsaved' ? r.userHide : undefined;
    r.undone = true;
    this.unhide(r);
    if (id) this.forgetRule(id); // it failed a later check
    r.fixedDecision = undefined;
    r.verdict = undefined;
    r.userHide = undefined;
    r.userKeep = true;
    this.toast ??= new Toast();
    if (reason) this.toast.show('Winnow restored the pop-up. ' + checkInteraction(reason), 10000);
    else this.toast.show('Not hidden: Winnow could not remove this pop-up and leave the page usable. Use the site’s own close button.', 6000);
    this.refreshOverlay();
    this.report();
  }

  /** Undo a "Hide this": show the element again and drop the rule just made. */
  private undoPicked(r: Region): void {
    const forget = r.userHide && r.userHide !== 'pending' && r.userHide !== 'unsaved' ? r.userHide : undefined;
    this.unhide(r);
    r.fixedDecision = undefined;
    r.verdict = undefined;
    r.userHide = undefined;
    r.userKeep = true; // not judged again in this visit
    r.undone = true; // a rule id still on its way is forgotten when it arrives
    if (forget) {
      this.forgetRule(forget);
    }
    this.toast?.show('Shown again. No rule was kept.', 3000);
    this.refreshOverlay();
    this.report();
  }

  private addLocalRule(rule: { id: string; sig: string; shape: string; path: string; strip?: true; player?: true; popup?: boolean }): void {
    if (!this.hello) return;
    const ur = (this.hello.userRules ??= { keep: [], hide: [] });
    if (!ur.hide.some((h) => h.id === rule.id)) ur.hide = [...ur.hide, rule];
    this.watchRules();
  }

  private dropLocalRule(id: string): void {
    const ur = this.hello?.userRules;
    if (ur) ur.hide = ur.hide.filter((h) => h.id !== id);
  }

  /** A pop-up rule applied on this page: watch for its backdrop or scroll lock coming back. */
  private popupGuard = false;

  private readonly pendingStrips = new Map<string, boolean>();

  /** During an entrance animation a faded main column can temporarily
   * make an unchanged edge strip look like a blocking modal. Leave the
   * strip visible until the animation ends, then rerun every safety check.
   * Wait at most once per rule, even if the page restarts the animation. */
  private waitForEntrance(id: string): boolean {
    if (this.pendingStrips.has(id)) return this.pendingStrips.get(id)!;
    const fade = document.getAnimations().slice(0, 24).find(animation => {
      const effect = animation.effect;
      if (animation.playState !== 'running' || !(effect instanceof KeyframeEffect) ||
          !(effect.target instanceof Element) || !(Number(effect.getComputedTiming().endTime) <= 2500)) return false;
      const target = effect.target;
      return Number(getComputedStyle(target).opacity) < 0.9 &&
        target.getBoundingClientRect().width >= innerWidth / 3 &&
        target.getBoundingClientRect().height >= innerHeight / 3;
    });
    if (!fade) return false;
    this.pendingStrips.set(id, true);
    const retry = () => {
      if (!this.pendingStrips.get(id)) return;
      this.pendingStrips.set(id, false);
      this.watchRules();
    };
    setTimeout(retry, 2600);
    void fade.finished.then(retry, retry);
    return true;
  }

  /**
   * Re-apply the user's "Hide this" rules for this site: on load, on every insertion, when a
   * dialog opens, and when the rule list changes. Not a scan: no model is asked (N4, N7).
   */
  private applyUserHides(): void {
    const rules = this.hello?.userRules?.hide ?? [];
    for (const rule of rules) {
      if (this.skippedRules.has(rule.id)) continue;
      for (const found of findPicked(rule.path, rule.shape)) {
        const known = this.regions.get(found);
        if (known?.userHide || known?.userKeep) continue;
        const unit = this.unitForRule(found, rule.popup);
        const el = unit ? unit.main : found;
        const owner = this.regions.get(el);
        if (owner?.userHide || owner?.userKeep) continue;
        // A saved hide that would cover most of the page is not applied silently: skip it and
        // offer to remove it (H1). A pop-up is judged as a unit instead (N1, N5).
        // A streaming document can draw an ordinary wrapper before
        // parsing any of its contents. Wait for a meaningful size check.
        // A previous visit's pop-up can match an ordinary article here.
        // Only exempt a part while it is actually in a pop-up.
        const part = rule.popup === false && popupUnitFor(el, () => !checkPage({ scroll: false }).ok).popup;
        if (!unit && !part && document.readyState === 'loading' &&
            !el.matches('img, iframe, video, canvas, svg, object, embed')) continue;
        if (rule.player) {
          const key = playerKey(el);
          const frame = el.querySelector(':scope > iframe');
          const self = frame && frameSelves.get(frame);
          if (unit || !key || !rule.shape.endsWith(key) || self?.inputs || self?.password || !isPlayerShell(el)) {
            this.skipRule(rule.id, SKIP_PLAYER);
            continue;
          }
        }
        if (rule.strip && unit && isPictureStrip(el) && this.waitForEntrance(rule.id)) continue;
        if (rule.strip && (unit || !isPictureStrip(el))) {
          this.skipRule(rule.id, SKIP_STRIP);
          continue;
        }
        if (!unit && !part && tooBig(el)) {
          this.skipRule(rule.id, SKIP_TOO_BIG);
          continue;
        }
        if (rule.popup !== undefined && !unit && !part) {
          // Do not take an unrelated block just because it is small. A
          // closed dialog can still open later, so leave its rule pending.
          if (el.getClientRects().length && getComputedStyle(el).visibility === 'visible') {
            this.skipRule(rule.id, SKIP_CHANGED);
          }
          continue;
        }
        if (known && known !== owner) this.forget(known);
        if (owner) this.forget(owner);
        const r: Region = { el, found: { el, kind: 'picked', fixed: getComputedStyle(el).position === 'fixed' }, status: 'judged', sig: '', hidden: 'no', userKeep: false, queuedAt: 0, attempts: 0 };
        r.verdict = { verdict: 'ad', p: 1, source: 'user' };
        r.fixedDecision = { action: 'hide', rule: 'user', reason: 'you hid this' };
        r.userHide = rule.id;
        this.regions.set(el, r);
        // The user asked for these: collapse at once rather than hold their space.
        this.collapseNow = true;
        try {
          this.hideNow(r, rule.player);
        } finally {
          this.collapseNow = false;
        }
        if (rule.strip || rule.player) this.watchStrip(r, !!rule.player);
        if (!unit) continue;
        // The same proof as for a pick (F6): not applied where the page cannot be shown to work.
        const skip = (reason?: PopupInteraction) => {
          this.unhide(r);
          this.regions.delete(el);
          this.skipRule(rule.id, SKIP_DIMMED, reason);
          this.refreshOverlay();
          this.report();
        };
        const again = this.provenRules.has(rule.id);
        const proven = () => {
          this.provenRules.add(rule.id);
          if (!again) this.tellApplied(r, rule.id);
        };
        if (!this.hideUnit(r, unit, proven, skip, again)) skip();
      }
    }
  }

  /** The pop-up a saved rule takes away, or null for an ordinary item or one part of a pop-up (G2). */
  private unitForRule(found: Element, popup: boolean | undefined): PopupUnit | null {
    if (popup === false) return null;
    const unit = popupUnitFor(found, () => !checkPage({ scroll: false }).ok);
    if (!unit.popup) return null;
    if (found !== unit.main && found !== unit.box && composedContains(unit.box, found) && !isAllOf(found, unit.box)) return null;
    return unit;
  }

  /**
   * On the first three visits a pop-up rule is applied, say so on the page, with a way back that
   * depends on no check (round 10): nobody should have an odd page and nothing saying why.
   */
  private tellApplied(r: Region, id: string): void {
    if (window !== window.top) return;
    void this.send({ type: 'ruleApplied', id }).then((res) => {
      const n = (res as { n?: number } | undefined)?.n ?? 0;
      if (n < 1 || n > 3) return;
      this.appliedHere.add(id);
      if (this.skippedRules.has(id) && !this.shownRules.has(id)) this.reverseNotice(id);
      if (this.dead || this.regions.get(r.el) !== r || r.hidden === 'no') return;
      this.toast ??= new Toast();
      const pending = r.unit && !r.unit.settled ? 'Checking the page after hiding a pop-up you chose to hide…' : undefined;
      r.dismissNotice = this.toast.action('Winnow hid a pop-up you chose to hide here. Page not working?', 'Undo', () => this.undoPicked(r), 10000, false, null, pending);
    });
  }

  /** The toolbar popup's "Show it again": the pop-ups come back for this visit; the rules stay. */
  private showPopups(onlyRule?: string): void {
    for (const r of [...this.regions.values()]) {
      if (!r.unit || !r.userHide || (onlyRule && r.userHide !== onlyRule)) continue;
      this.skippedRules.add(r.userHide);
      this.shownRules.add(r.userHide);
      this.toast?.destroy();
      this.forget(r);
    }
    this.refreshOverlay();
    this.report(true);
  }
  private readonly shownRules = new Set<string>();

  /** Return a notice only once, including when the worker replies after a rollback. */
  private reverseNotice(id: string): void {
    if (this.appliedHere.delete(id)) void this.send({ type: 'ruleApplied', id, reversed: true });
  }

  /** A rule not applied on this visit: tell the user once, with a way to remove it. */
  private skipRule(id: string, text: string, reason?: PopupInteraction): void {
    if (this.skippedRules.has(id)) return;
    this.skippedRules.add(id);
    this.reverseNotice(id);
    // Once per rule, not once per visit (F6): the rules already reported are kept in storage.
    void this.send({ type: 'ruleTold', id }).then((res) => {
      if (!this.hello?.run.enabled || !this.hello.userRules?.hide.some((rule) => rule.id === id)) return;
      const told = (res as { told?: boolean } | undefined)?.told;
      // A reversal after an interaction is different from skipping the
      // rule. Explain each reversal even after the first rule notice.
      const message = reason ? 'Winnow restored the pop-up. ' + checkInteraction(reason) : text;
      if (!told) this.tellSkipped(id, message);
      else if (reason) (this.toast ??= new Toast()).show(message, 10000);
    });
  }

  private tellSkipped(id: string, text: string): void {
    this.toast ??= new Toast();
    const dismiss = this.toast.action(text, 'Remove rule', () => {
      this.forgetRule(id);
      this.toast?.show('Rule removed.', 3000);
    }, 10000);
    this.skippedNotice = { id, dismiss };
  }

  /**
   * After a pop-up was hidden and the page shown to work: the site may put its dimmer or its lock
   * back later. They are taken away again; if the page then still does not work soon after the
   * hide, the pop-up comes back and the user is told (N1).
   */
  private guardPopups(): void {
    if (!this.popupGuard || this.revealed || this.dead) return;
    for (const r of [...this.regions.values()]) {
      if (!r.unit || !r.userHide || r.hidden === 'no' || r.unit.recheck()) continue;
      const id = r.userHide;
      if (id === 'pending' || id === 'unsaved') {
        this.refusePicked(r);
        continue;
      }
      this.unhide(r);
      this.regions.delete(r.el);
      this.skipRule(id, SKIP_DIMMED);
      this.report();
    }
  }

  // ---------------------------------------------------------------- dynamic pages

  private observe(): void {
    this.io = new IntersectionObserver(
      (entries) => {
        let any = false;
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          this.io?.unobserve(e.target);
          const r = this.regions.get(e.target);
          if (r && r.status === 'new') {
            r.status = 'queued';
            r.queuedAt = performance.now();
            this.queue.push(r);
            any = true;
          }
        }
        if (any) this.schedulePump();
      },
      { rootMargin: `${Math.round(NEAR_PX * 100)}% 0px` },
    );
    this.holdIo = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const r = this.regions.get(e.target);
        if (!r || r.hidden !== 'hold' || this.revealed) continue;
        if (e.isIntersecting) {
          this.awayHolds.delete(r);
          // Register narrow holds while still on screen. Otherwise the first scroll past
          // one is missed and a single scroll back can leave a permanent gap.
          if (e.boundingClientRect.width <= innerWidth * 0.35 && !r.guess) {
            this.sideHolds.add(r);
            this.sideY = scrollY;
          }
        } else this.awayHolds.add(r);
      }
      if (this.awayHolds.size) this.scheduleAway();
    });
    this.mo = new MutationObserver((records) => {
      const tracked = this.regions.size > 0;
      let changed = false;
      let refilled = false;
      let relabelled: Element | undefined;
      for (const rec of records) {
        if (rec.type === 'attributes') {
          if (!tracked) continue;
          const owner = this.ownerRegion(rec.target as Element);
          // A decorative spacer can become an accessible control with
          // only an attribute change. Release the surround before paint.
          if (!owner) this.releaseSurround(rec.target as Element);
          if (!owner || owner.hidden === 'no' || owner.userHide) continue;
          // The old signature may have the same words. Re-evaluate the
          // ownership of any adjacent action before the next paint.
          owner.raw = undefined;
          if (owner.copy) owner.copy = rowCopy(owner.el);
          this.dirtyRegions.add(owner);
          changed = refilled = true;
          continue;
        }
        changed = true;
        if (rec.type === 'childList') {
          for (const n of rec.addedNodes) {
            if (n.nodeType !== Node.ELEMENT_NODE || isOwnUi(n as Element)) continue;
            this.pendingRoots.add(n as Element);
            this.sweepMarks(n as Element);
          }
        }
        // A previously ordinary card can acquire a disclosure by a text
        // edit alone. No element was added and it may have no owner yet.
        const wording = rec.type === 'characterData' ? rec.target : rec.addedNodes.length === 1 ? rec.addedNodes[0] : null;
        if (wording instanceof Text && wording.length <= 48 && bareLabel(wording.data)) {
          const badge = wording.parentElement;
          const card = badge?.parentElement;
          if (card && badge === card.firstElementChild && !this.regions.has(card) &&
              badge.nextElementSibling?.matches('h1,h2,h3,h4,[role=heading]') &&
              card.childElementCount <= 5 && card.matches('article,li,div,section')) this.pendingRoots.add(badge);
        }
        if (!tracked) continue;
        // Content changing inside a tracked region (recycled feed nodes).
        const target = rec.target.nodeType === Node.ELEMENT_NODE ? (rec.target as Element) : rec.target instanceof ShadowRoot ? rec.target.host : rec.target.parentElement;
        const owner = target ? this.ownerRegion(target) : undefined;
        // A released surround may consist of spacers again after a page
        // replaces the temporary content next to a held frame.
        if (target && this.surroundParents.has(target)) this.scheduleGroups();
        // A publisher can append its controls to a collapsed banner. Release
        // the old boundary before paint and judge the smaller banner afresh.
        if (owner && target && owner.hidden !== 'no' && !owner.userHide && (rec.addedNodes.length || rec.type === 'characterData')) {
          // Merged cards no longer have individual descriptors. A newly
          // inserted button can leave the combined text and link signature
          // unchanged, even if the button now replaces the whole reel.
          if (owner.merged && [...rec.addedNodes].some(addsControl)) {
            this.forget(owner);
            this.pendingRoots.add(owner.el);
            refilled = true;
            continue;
          }
          // A feed may clear its hidden cards again before the next batched
          // scan. A publisher story replacing just one of the merged cards
          // must be checked now, even if the other cards never emptied.
          if (owner.merged && [...rec.addedNodes].some(n => n instanceof Element &&
              (n.matches('a[href], h1, h2, h3, h4, h5, h6') || n.querySelector('a[href], h1, h2, h3, h4, h5, h6')))) {
            refilled = true;
          }
          const label = owner.found.label?.el;
          const link = label && linkAfterCaption(label);
          if (label?.parentElement?.contains(target) && link?.querySelector('img') &&
              !label.contains(target) && !link.contains(target) && !offerHeadline(link, target) &&
              (rec.type === 'characterData' ? siteAddition(rec.target) :
                [...rec.addedNodes].some(n => n !== link && n !== label && siteAddition(n)))) {
            const caption = owner.found.label;
            const pair = owner.pairedPhoto;
            const recheckPicture = pair?.link === link && pair.link.href === pair.href &&
              pair.photo === link.querySelector('img') && (pair.photo.currentSrc || pair.photo.src) === pair.src;
            // A scroll since the original hide does not create a space
            // to reserve. Transfer the collapse when narrowing to the ad.
            const alreadyCollapsed = owner.hidden === 'hide';
            this.forget(owner);
            this.pendingRoots.add(owner.el);
            // Recheck both boundaries after releasing the parent. Keep an
            // unambiguous creative out of the very first frame with the
            // new story, even if the regular discovery queue is busy.
            if (caption && this.running && this.hello?.run.auto && !this.hello.highlightOnly &&
                !this.revealed && !owner.found.fixed && owner.el.contains(link) &&
                label.textContent?.trim().toLowerCase() === caption.text.toLowerCase() &&
                advertPart(owner.el, label) === link && !labelVeto(label, owner.el, caption.text) &&
                !labelVeto(label, link, caption.text) && labelPlacement(link, label) &&
                this.earlyHide({ el: link, kind: 'labelled', label: caption, fixed: false, labelUnit: true }, recheckPicture, alreadyCollapsed)) {
              this.pump();
            }
            refilled = true;
            continue;
          }
        }
        if (owner) this.dirtyRegions.add(owner);
        // Changing just a caption doesn't insert an element for the early
        // pass. Recheck a single visible picture promptly. Only a fresh
        // discovery of that same unit can use the usual pre-paint checks.
        if (records.length === 1 && this.hello?.run.auto && owner?.hidden === 'no' &&
            owner.status === 'judged' && !owner.userKeep && !owner.userHide &&
            owner.desc?.images === 1 && !owner.desc.frame && !owner.desc.label && owner.desc.links.offsite) {
          if (wording instanceof Text && wording.length <= 48 && bareLabel(wording.data)) relabelled = owner.el;
        }
        if (owner?.emptied && rec.addedNodes.length) refilled = true;
        // Round 10: something of the site's may have joined a wrapper that went with its adverts;
        // a wrapper taken out is measured again as it would look.
        const g = this.groups.size && (!owner || owner.hidden === 'no') ? target?.closest(`[${GROUP_ATTR}]`) : null;
        if (g && this.groups.has(g)) {
          // A group only removes spare space. Release it in this mutation
          // checkpoint when content arrives, before a frame can be drawn.
          // Genuine hides on the individual adverts stay in force.
          if (rec.addedNodes.length || rec.type === 'characterData') {
            this.groups.delete(g);
            this.staleGroups.delete(g);
            g.removeAttribute(GROUP_ATTR);
          } else {
            this.staleGroups.add(g);
          }
          this.scheduleGroups();
        }
      }
      if (!changed) return;
      if (refilled || relabelled) {
        clearTimeout(this.flushTimer);
        this.flush(relabelled);
      } else if (!this.flushTimer) this.flushTimer = setTimeout(() => this.flush(), 350);
    });
    this.mo.observe(document.documentElement, CONTENT_MUTATIONS);
    if (this.listening) return;
    this.listening = true;
    addEventListener('popstate', () => this.checkUrl(true));
    const nav = (globalThis as unknown as { navigation?: EventTarget }).navigation;
    nav?.addEventListener('navigatesuccess', () => setTimeout(() => this.checkUrl(), 50));
    // The reader has started: from now on an automatic hide in view keeps its space (see
    // apply()). Programmatic scrolls by the page itself before any input count too; that only
    // makes Winnow more cautious, except right after an in-page navigation, where the router's
    // own scroll to the new page's place is not reading.
    addEventListener('pointerdown', () => {
      this.pointerDown = true;
      this.engaged = true;
      this.pressed = true;
    }, { capture: true, passive: true });
    addEventListener('keydown', (e) => {
      this.engaged = true;
      this.pressed = e.key === 'Enter';
    }, { capture: true, passive: true });
    const moved = (e: Event) => {
      if (!e.isTrusted) return; // a page's own, or Winnow's check that the wheel works
      this.engaged = true;
      this.pressed = false;
    };
    addEventListener('touchmove', moved, { capture: true, passive: true });
    addEventListener('wheel', moved, { capture: true, passive: true });
    addEventListener('scroll', () => {
      if (isProbing()) return;
      this.scrolledAt = performance.now();
      // A press that is followed by scrolling (the scrollbar) is no visit to another page.
      if (scrollY > 0) this.pressed = false;
      if (scrollY > 0 && this.scrolledAt - this.navigatedAt > ROUTER_SCROLL_MS) this.engaged = true;
      if (this.sideHolds.size) this.closeSide();
      if (this.awayHolds.size) this.scheduleAway();
    }, { capture: true, passive: true });
    const up = () => {
      this.pointerDown = false;
      if (this.awayHolds.size) this.scheduleAway();
      if (!this.userRun || this.revealed) return;
      for (const r of this.regions.values()) if (r.hidden === 'hold') this.collapse(r);
    };
    addEventListener('pointerup', up, { capture: true, passive: true });
    addEventListener('pointercancel', up, { capture: true, passive: true });
  }

  /** Whether the reader's last input was a press (click, tap, Enter) rather than a scroll. */
  private pressed = false;
  private scrolledAt = 0;
  private navigatedAt = -1e9;
  private freshView = false;
  /** Held spaces that have left the window, closed once the scroll rests. */
  private awayHolds = new Set<Region>();
  /** Narrow holds that might be in a side column. closeUnseen verifies the actual drift. */
  private sideHolds = new Set<Region>();
  private sideY = 0;
  private sideDriftAt = -Infinity;

  /**
   * Round 10 (G10): above the window in a narrow side column, with the main text beside it. The
   * scroll position cannot make up for it without moving the text, so it closes in the same frame
   * as a movement of the page of at least a few lines: the text stays with the scroll, and only
   * the side column, itself moving, is drawn from its new place.
   */
  private closeSide(): void {
    const step = Math.abs(scrollY - this.sideY);
    this.sideY = scrollY;
    if (step < 24 || step > innerHeight * 4 || this.revealed || this.pointerDown || !this.running) return;
    for (const r of [...this.sideHolds]) {
      // A long wheel gesture can cross multiple held placements. Allow
      // only one visible sidebar displacement in a shift window. Unseen
      // collapses with no movement are still handled when scrolling rests.
      if (performance.now() - this.sideDriftAt < 1000) break;
      if (r.hidden !== 'hold' || r.guess || !r.el.isConnected || this.regions.get(r.el) !== r) {
        this.sideHolds.delete(r);
        continue;
      }
      if (r.el.getBoundingClientRect().bottom > 0) continue;
      this.sideHolds.delete(r);
      if (this.closeUnseen(r, true)) this.awayHolds.delete(r);
    }
  }

  private awayTimer: ReturnType<typeof setTimeout> | undefined;

  private scheduleAway(): void {
    clearTimeout(this.awayTimer);
    this.awayTimer = setTimeout(() => this.closeAway(), SCROLL_REST_MS);
  }

  /**
   * Round 9 (F18): a held space never closes while it is in view, not on a timer and not on a
   * scroll. It closes when it has left the window and the scroll rests, and the scroll position
   * is corrected in the same task, so nothing the reader sees moves. Where that cannot be done
   * (two columns in view, and only one would move) it stays held, out of sight, and is tried
   * again after the next scroll.
   */
  private closeAway(): void {
    if (this.revealed || this.pointerDown || !this.running) return;
    const now = performance.now();
    if (now - this.scrolledAt < SCROLL_REST_MS - 20) return this.scheduleAway();
    for (const r of [...this.awayHolds]) {
      if (r.guess) {
        this.awayHolds.delete(r);
        continue;
      }
      if (r.hidden !== 'hold' || !r.el.isConnected || this.regions.get(r.el) !== r) {
        this.awayHolds.delete(r);
        continue;
      }
      const b = r.el.getBoundingClientRect();
      if (b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth && b.width && b.height && !clippedAway(r.el, b)) {
        this.awayHolds.delete(r); // back in view: holdIo says when it leaves again
        continue;
      }
      if (this.closeUnseen(r)) this.awayHolds.delete(r);
    }
  }

  private closeUnseen(r: Region, moving = false): boolean {
    const col = r.el.getBoundingClientRect();
    const refs = viewRefs(r.el);
    const above = r.el.getBoundingClientRect().top < innerHeight;
    if (!refs.length && above) return false;
    const scroller = scrollerOf(r.el);
    const top0 = scroller.scrollTop;
    this.collapse(r);
    this.updateGroups();
    // A sideways move (an item of a carousel scrolled out to the left) cannot be made up for.
    const drift = () =>
      refs.map((f) => {
        if (!f.el.isConnected) return 0;
        const b = f.el.getBoundingClientRect();
        return Math.abs(b.left - f.left) < 1 ? b.top - f.top : Infinity;
      });
    const d = drift();
    const first = d[0] ?? 0;
    if (d.every((x) => Math.abs(x) < 1)) return true;
    if (Number.isFinite(first) && d.every((x) => Math.abs(x - first) < 1)) {
      scroller.scrollTo({ top: top0 + first, behavior: 'instant' });
      if (drift().every((x) => Math.abs(x) < 1)) return true;
    }
    const side = d.length > 0 && Number.isFinite(d.reduce((a, b) => a + Math.abs(b), 0)) && d.some((x, i) => Math.abs(x) < 1 && refs[i]!.width > innerWidth * 0.35)
      && d.every((x, i) => Math.abs(x) < 1 || (refs[i]!.width <= innerWidth * 0.35 && refs[i]!.left >= col.left - 12 && refs[i]!.left + refs[i]!.width <= col.right + 12));
    if (side && moving) {
      this.sideDriftAt = performance.now();
      return true;
    }
    // It cannot close unseen: the space is put back exactly as it was.
    this.unhide(r);
    r.hidden = 'hold';
    r.el.setAttribute(STATE_ATTR, 'hold');
    this.enforce(r);
    this.updateGroups();
    scroller.scrollTo({ top: top0, behavior: 'instant' });
    this.holdIo?.observe(r.el);
    if (side) this.sideHolds.add(r);
    this.sideY = scrollY;
    return false;
  }

  /** Open shadow roots the page observer also watches (it does not see into them by itself, F12). */
  private shadows = new Set<ShadowRoot>();
  private emptyComponents = new Set<Element>();
  private componentTimer: ReturnType<typeof setTimeout> | undefined;
  private componentWait = 400;

  private releaseSurround(el: Element): void {
    const surround = this.groups.size && el.closest(`[${GROUP_ATTR}="hold"]`);
    if (surround && this.groups.delete(surround)) {
      surround.removeAttribute(GROUP_ATTR);
      this.scheduleGroups();
    }
  }

  private watchShadow(sr: ShadowRoot): void {
    if (!this.mo || this.shadows.has(sr) || this.shadows.size >= MAX_WATCHED_SHADOWS) return;
    if (this.shadows.size % 200 === 199) for (const s of this.shadows) if (!s.host.isConnected) this.shadows.delete(s);
    this.shadows.add(sr);
    this.mo.observe(sr, CONTENT_MUTATIONS);
  }

  /**
   * A component that has drawn nothing yet: attaching a shadow root is not a change the page
   * reports, so it is looked at again after 0.4, 0.8 … 12.8 s, and no longer.
   */
  private awaitComponent(el: Element): void {
    if (this.emptyComponents.size < 500) this.emptyComponents.add(el);
    if (this.componentTimer || this.componentWait > 13000) return;
    this.componentTimer = setTimeout(() => {
      this.componentTimer = undefined;
      this.componentWait *= 2;
      if (!this.running) return;
      let ready = false;
      for (const e of this.emptyComponents) {
        if (e.isConnected && !e.shadowRoot) continue;
        this.emptyComponents.delete(e);
        if (!e.isConnected) continue;
        this.releaseSurround(e);
        this.pendingRoots.add(e);
        ready = true;
      }
      if (ready) this.flush();
      const next = this.emptyComponents.values().next().value;
      if (next) this.awaitComponent(next);
    }, this.componentWait);
  }

  private ownerRegion(el: Element): Region | undefined {
    let i = 0;
    for (let p: Element | null = el; p && i < 40; p = composedParent(p), i++) {
      const r = this.regions.get(p);
      if (r) return r;
    }
    return undefined;
  }

  /**
   * The signatures of judged regions whose content changed, read as the reader would see them.
   * A hidden region reads differently (no capitals from its style, no spaces between blocks), so
   * read in place it always looked new: it was released, judged and hidden again at every change
   * inside it, for ever in a widget that keeps changing (round 10). Hidden ones are put in place,
   * read and hidden again in this one task, so nothing of it is drawn.
   */
  private signaturesAsShown(regions: Region[]): Map<Region, string> {
    const out = new Map<Region, string>();
    const due: { r: Region; raw: string }[] = [];
    for (const r of regions) {
      if (this.regions.get(r.el) !== r || !r.el.isConnected || r.userHide || r.status !== 'judged') continue;
      if (r.hidden === 'no' || this.revealed || this.hello?.highlightOnly) {
        out.set(r, signature(describe(r.found)));
        continue;
      }
      const raw = rawContent(r.el);
      if (raw === r.raw) continue;
      if (r.copy) {
        const next = rowCopy(r.el);
        const clipped = next && onlyClipping(r.copy, next);
        r.copy = next;
        if (clipped) {
          r.raw = raw;
          continue;
        }
      }
      due.push({ r, raw });
    }
    if (!due.length) return out;
    this.asShown(due.map((d) => d.r), () => {
      for (const { r, raw } of due) {
        const d = describe(r.found);
        // Emptied by the page (a feed that takes its cards out while their row is out of view):
        // there is nothing to give back, and released, the page would fill it again and the hide
        // would start over, for ever. Whatever is put in it next is looked at then.
        r.emptied = nothingIn(r.el, d);
        // A bookmark button or shadow host adds no words or links. It can
        // still move the boundary inside a previously safe wrapper.
        const label = r.found.label?.el;
        const split = d.facts?.slotAndSite || (label && r.el.contains(label) &&
          ((!d.facts?.labelUnit && picturePart(r.el, label) !== r.el) || advertPart(r.el, label) !== r.el));
        const sig = r.emptied ? r.sig : split ? '' : signature(d);
        out.set(r, sig);
        if (sig === r.sig) r.raw = raw;
      }
    });
    return out;
  }

  /** Runs `read` with these hidden regions in place, and hides them again before anything is drawn. */
  private asShown<T>(regions: Region[], read: () => T): T {
    const undo: (() => void)[] = [];
    const lift = (el: Element, attr: string) => {
      const v = el.getAttribute(attr);
      if (v === null) return;
      el.removeAttribute(attr);
      undo.push(() => el.setAttribute(attr, v));
    };
    for (const r of regions) {
      lift(r.el, STATE_ATTR);
      const caption = adjacentCaption(r.el);
      if (caption && this.groups.has(caption)) lift(caption, GROUP_ATTR);
      for (let g = r.el.closest(`[${GROUP_ATTR}]`); g; g = g.parentElement?.closest(`[${GROUP_ATTR}]`) ?? null) lift(g, GROUP_ATTR);
      if (!r.restoreInline) continue;
      const style = (r.el as HTMLElement).style;
      const prop = r.hidden === 'hide' ? 'display' : 'visibility';
      const [value, priority] = [style.getPropertyValue(prop), style.getPropertyPriority(prop)];
      if (r.restoreInline.display) style.setProperty(prop, r.restoreInline.display, r.restoreInline.priority);
      else style.removeProperty(prop);
      undo.push(() => style.setProperty(prop, value, priority));
    }
    try {
      return read();
    } finally {
      for (const u of undo.reverse()) u();
    }
  }

  private flush(relabelled?: Element): void {
    this.flushTimer = undefined;
    if (!this.running) return;
    if (this.checkUrl()) return;
    // Recycled nodes: content changed → drop the old verdict and judge again.
    const wait = new Set<Region>();
    const sigNow = this.signaturesAsShown([...this.dirtyRegions]);
    const collapsed = new Set<Element>();
    for (const r of this.dirtyRegions) {
      // A region forgotten meanwhile (SPA navigation, merged into a widget) must not touch the
      // element: a newer region may own it now, and unhiding would leave it counted but visible.
      if (this.regions.get(r.el) !== r || !r.el.isConnected) continue;
      if (r.userHide) continue;
      if (r.status !== 'judged') {
        if (r.status === 'sent' && r.hidden !== 'no') wait.add(r); // its answer is on the way: looked at again after it
        continue;
      }
      if ((sigNow.get(r) ?? r.sig) === r.sig) continue;
      // What discovery found in the old content (its label element, the unit it chose, its kind)
      // may no longer hold: forget the region and let discovery look at the element afresh, so
      // a label the new content carries is found and an emptied one stops counting (round 7:
      // B2 on a real recommendation tile, whose label line is refilled in place).
      if (r.hidden === 'hide' && r.desc?.label && !r.desc.frame && !r.el.getClientRects().length) collapsed.add(r.el);
      this.forget(r);
      this.pendingRoots.add(r.el);
    }
    this.dirtyRegions = wait;
    // A change outside a card can revoke the grid's payment declaration.
    const checkedLists = new Map<Element, boolean>();
    const checkedOffers = new Map<Element, Map<string, boolean>>();
    // Forget detached regions (frees their place in the live budget).
    for (const [el, r] of this.regions) {
      if (!el.isConnected) {
        this.regions.delete(el);
        this.io?.unobserve(el);
        this.dropDetached(r);
      } else if (!r.userHide && r.hidden !== 'no' &&
          (lostDeclaration(el, checkedLists) || lostOfferContext(el, r.desc?.facts, checkedOffers))) {
        this.forget(r);
        this.pendingRoots.add(el);
      }
    }
    if (this.limited && this.live() < (this.hello?.maxCandidates ?? 0) * 0.9) this.limited = false;
    // New content: scan the smallest set of roots (ancestor walk, not pairwise comparison).
    const roots = new Set([...this.pendingRoots].filter((el) => el.isConnected));
    this.pendingRoots.clear();
    const top: Element[] = [];
    for (const el of roots) {
      let covered = false;
      for (let p = composedParent(el); p; p = composedParent(p)) if (roots.has(p)) covered = true;
      if (!covered) top.push(el);
    }
    const scanSet = new Set(top.map((el) => this.scanRootFor(el)));
    const scanRoots: Element[] = [];
    for (const el of scanSet) {
      let covered = false;
      for (let p = composedParent(el); p; p = composedParent(p)) if (scanSet.has(p)) covered = true;
      if (!covered) scanRoots.push(el);
    }
    if (scanRoots.length > 12) void this.scan(document.body, undefined, collapsed);
    else for (const root of scanRoots) void this.scan(root, undefined, collapsed, relabelled);
    if (scanRoots.length) this.applyUserHides();
    this.schedulePump();
    this.refreshOverlay();
    this.report();
  }

  /** Scan from the parent so a new card is seen together with its siblings. */
  private scanRootFor(el: Element): Element {
    const p = composedParent(el);
    if (!p || p === document.documentElement) return document.body;
    return p === document.body ? el : p;
  }

  /**
   * A region whose element left the page: its marker goes too, so that a site that keeps the
   * node and puts it back later (also inside a shadow root) does not bring back something
   * hidden that nothing lists (F5). A user's pop-up unit stays as it is: undoing it here would
   * lock the page again.
   */
  private dropDetached(r: Region): void {
    if (r.unit) this.keepLoose(r);
    else if (r.hidden !== 'no' && !r.el.isConnected) this.unhide(r);
    r.hidden = 'no';
    this.holdIo?.unobserve(r.el);
  }

  /** Early hides still without an answer, whatever became of their request: to be asked again. */
  private unanswered(): Region[] {
    const rs = [...this.regions.values()].filter((r) => r.early && !r.verdict && !r.skip && r.status !== 'judged');
    for (const r of rs) {
      r.status = 'new';
      r.attempts = 0;
    }
    return rs;
  }

  /**
   * Winnow's markers on nodes it does not track: a page that keeps the HTML (or the nodes) of a
   * view and puts it back later brings the markers along, and with them something hidden that
   * nothing lists. The markers go; the scan that follows finds the adverts afresh (F5).
   */
  private sweepMarks(root: Element): void {
    const marked = [...root.querySelectorAll(`[${STATE_ATTR}],[${GROUP_ATTR}]`)];
    if (root.hasAttribute(STATE_ATTR) || root.hasAttribute(GROUP_ATTR)) marked.push(root);
    if (!marked.length) return;
    const extra = new Set<Element>();
    for (const r of this.regions.values()) for (const x of r.unit?.extra ?? []) extra.add(x.el);
    for (const us of this.looseUnits.values()) for (const u of us) for (const x of u.extra) extra.add(x.el);
    for (const el of marked) {
      if (!this.groups.has(el)) el.removeAttribute(GROUP_ATTR);
      if (this.regions.has(el) || extra.has(el) || !el.hasAttribute(STATE_ATTR)) continue;
      el.removeAttribute(STATE_ATTR);
      const st = (el as HTMLElement).style;
      if (st?.getPropertyValue('display') === 'none' && st.getPropertyPriority('display')) st.removeProperty('display');
      if (st?.getPropertyValue('visibility') === 'hidden' && st.getPropertyPriority('visibility')) st.removeProperty('visibility');
    }
  }

  /** Same-document navigation (SPA): invalidate everything tied to the old view. */
  private checkUrl(moved = false): boolean {
    if (location.href === this.lastUrl) return false;
    const prev = this.lastUrl;
    this.lastUrl = location.href;
    if (new URL(prev).pathname === location.pathname && new URL(prev).search === location.search) return false; // hash only
    // The reader went to another page of the site (a click, Enter, or Back): it starts like a
    // fresh one, with no held boxes (F18). A site that changes the address while the reader
    // scrolls (an endless article list) has not changed the page: what is held stays held.
    if (moved || this.pressed) {
      this.engaged = false;
      this.pressed = false;
      const at = this.navigatedAt = performance.now();
      // The document's first paint belongs to the previous view. Allow
      // the new view's first rendering pass to collapse its own pictures.
      // Once that frame is drawn a late picture must protect the reader.
      this.freshView = true;
      requestAnimationFrame(() => setTimeout(() => {
        if (this.navigatedAt === at) this.freshView = false;
      }, 0));
      if (!this.revealed) for (const r of this.regions.values()) if (r.hidden === 'hold' && r.el.isConnected) this.collapse(r);
    }
    this.generation++;
    this.inFlight = 0;
    this.queue = [];
    this.escQueue = [];
    this.escInFlight = 0;
    this.cache.clear();
    this.limited = false;
    this.finished = false;
    this.answered = false;
    this.componentWait = 400;
    for (const [el, r] of this.regions) {
      if (!el.isConnected || r.hidden === 'no') {
        this.regions.delete(el);
        this.dropDetached(r);
        el.removeAttribute(DEBUG_CAND_ATTR);
        el.removeAttribute(DEBUG_VERDICT_ATTR);
        el.removeAttribute(DEBUG_SELF_ATTR);
        this.io?.unobserve(el);
      }
    }
    // Changes recorded for regions just forgotten belong to the old view: drop them (a stale
    // entry used to unhide an element a newer region had hidden, N7). Regions still tracked
    // (hidden ones survive navigation) are re-checked, since their content may have changed.
    for (const r of this.dirtyRegions) if (this.regions.get(r.el) !== r) this.dirtyRegions.delete(r);
    if (this.dirtyRegions.size && !this.flushTimer) this.flushTimer = setTimeout(() => this.flush(), 350);
    void this.send({ type: 'navigated', docId: this.docId, generation: this.generation });
    // A region the early pass hid and the model had not answered yet survives (it is hidden),
    // but its place in the cleared queue went: queue it again, or it stays hidden uncounted.
    // Also one already sent: its answer belongs to the old generation and is dropped (F5).
    const unanswered = this.unanswered();
    void this.sayHello().then(() => {
      if (!this.running) return;
      for (const r of unanswered) if (this.regions.get(r.el) === r && r.status === 'new') this.enqueue(r);
      if (unanswered.length) this.pump();
      setTimeout(() => void this.scan(document.body), 300);
    });
    return true;
  }

  // ---------------------------------------------------------------- reporting

  private state(): FrameReport {
    let hidden = 0;
    let empty = 0;
    let judged = 0;
    let unsure = 0;
    let failed = 0;
    let answered = 0; // regions the model actually answered (not settled by the policy alone)
    let contested = 0;
    let byYou = 0;
    let reviewing = 0;
    for (const r of this.regions.values()) {
      if (r.status === 'judged') judged++;
      if (r.verdict) answered++;
      if (r.status === 'failed') failed++;
      if (r.decision?.action === 'unsure') unsure++;
      if (this.isHiding(r) && r.tamper && !this.revealed && !this.hello?.highlightOnly && r.hidden !== 'no' && !this.reallyHidden(r)) {
        contested++; // the page undid it; Winnow re-applies it after a pause (M4)
        continue;
      }
      if (this.isHiding(r) && !r.lost) {
        // Found again inside a region that is already hidden (a unit of a merged list): counted there.
        if (r.el.parentElement?.closest(`[${STATE_ATTR}]`)) continue;
        // A site filter can still hide the card or its parent. Count
        // rendered items across the page, including those below the fold.
        if (this.revealed && r.el.getAttribute(STATE_ATTR) === 'reveal' &&
            r.el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) reviewing++;
        // One unit everywhere (popup, reveal button, badge): a place on the page the user can see
        // and reveal. A merged list of paid tiles is one place, as its reveal chip is.
        if (r.merged) {
          hidden++;
          if (r.merged.empty && r.merged.empty === r.merged.units) empty++;
          continue;
        }
        if (r.userHide) {
          byYou++; // hidden by the user's own pick or "Hide this" rule: not called an advert
          continue;
        }
        hidden++; // in highlight-only mode: would be hidden
        if (!r.userHide && isEmptySlot(r.el, r.desc?.label?.text)) empty++;
      }
    }
    const busy = this.startPending || (this.userRun && document.readyState === 'loading') || this.scanning > 0 || this.inFlight > 0 || this.queue.length > 0 || this.escInFlight > 0 || this.escQueue.length > 0;
    const fatal = this.fatal();
    // The page changed after a finished scan: the built-in model looks at the new parts in
    // passing, and neither the badge nor the popup calls that a scan (round 10, G5).
    const again = busy && this.finished && this.hello?.backend === 'builtin';
    if (!busy && this.running) this.finished = true;
    const phase: FrameReport['phase'] = !this.hello?.run.enabled
      ? 'off'
      : fatal || (this.error && !busy && answered === 0 && failed > 0)
        ? 'error'
        : busy && !fatal
          ? 'scanning'
          : this.running || this.halted
            ? 'done'
            : 'idle';
    return {
      phase,
      ...(again && phase === 'scanning' ? { again } : {}),
      hidden: hidden + byYou,
      ...(byYou ? { byYou } : {}),
      scanned: this.scanned,
      empty,
      judged,
      candidates: this.regions.size,
      unsure,
      revealed: this.revealed,
      ...(this.revealed ? { reviewing } : {}),
      error: this.error,
      errorCode: this.errorCode,
      failed,
      limited: this.limited && this.live() >= (this.hello?.maxCandidates ?? 0) * 0.9,
      ...(this.halted ? { stopped: true } : {}),
      ...(contested ? { contested } : {}),
      ...this.popupRules(),
    };
  }

  /** Pop-up rules in force here, or shown again for this visit: the toolbar popup says so at its top. */
  private popupRules(): { popups?: string[]; popupsShown?: string[]; popupsSkipped?: string[] } {
    const saved = (this.hello?.userRules?.hide ?? []).map((h) => h.id);
    const on = [...this.regions.values()].filter((r) => r.unit && r.hidden !== 'no' && saved.includes(r.userHide ?? '')).map((r) => r.userHide!);
    const off = [...this.shownRules].filter((id) => saved.includes(id));
    const skipped = [...this.skippedRules].filter(id => !this.shownRules.has(id) && saved.includes(id));
    return {
      ...(on.length ? { popups: on } : {}),
      ...(off.length ? { popupsShown: off } : {}),
      ...(skipped.length ? { popupsSkipped: skipped } : {}),
    };
  }

  /** Is the region hidden right now (our marker in place and the style in effect)? */
  private reallyHidden(r: Region): boolean {
    // What the reader sees decides, not Winnow's marker: a page that strips the marker but
    // leaves the inline style in force has not undone the hide (round 7, M4).
    const cs = getComputedStyle(r.el);
    return cs.display === 'none' || cs.visibility === 'hidden';
  }

  /** Debug-mode snapshot of every region for the audit tool. */
  private dump(): unknown[] {
    const out: unknown[] = [];
    for (const el of document.querySelectorAll('[data-winnow-dump]')) el.removeAttribute('data-winnow-dump');
    for (const r of this.regions.values()) {
      const b = r.el.getBoundingClientRect();
      // Debug only: lets test tools match a dumped region to its element.
      r.el.setAttribute('data-winnow-dump', String(out.length));
      out.push({
        rect: { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height },
        fixed: r.found.fixed,
        viewportRect: { x: b.left, y: b.top, w: b.width, h: b.height },
        hasPlayer: !!r.el.querySelector('video, audio') || r.el.matches('video, audio'),
        status: r.status,
        kind: r.found.kind,
        unitTrace: r.found.unitTrace ?? null,
        desc: r.desc ?? null,
        verdict: r.verdict ?? null,
        decision: r.decision ?? null,
        hidden: r.hidden,
        error: r.lastError ?? null,
        errorCode: r.lastCode ?? null,
      });
    }
    return out;
  }

  /** Debug-mode: every region a fresh scan would consider, described, with the precheck. */
  private async probe(): Promise<unknown> {
    if (!document.body) return null;
    const found = await discover(document.body, { sliceMs: 50, isKnown: () => false, cancelled: () => false });
    for (const el of document.querySelectorAll('[data-winnow-probe]')) el.removeAttribute('data-winnow-probe');
    const regions = found.map((f, i) => {
      const d = describe(f);
      const b = f.el.getBoundingClientRect();
      f.el.setAttribute('data-winnow-probe', String(i));
      return { i, d, pre: precheck(d), sig: signature(d), fixed: f.fixed, rect: { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height } };
    });
    return {
      url: location.href,
      host: location.hostname,
      title: document.title.slice(0, 120),
      lang: document.documentElement.lang || '',
      viewport: { w: innerWidth, h: innerHeight },
      doc: { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight },
      regions,
    };
  }

  private lastReport = '';
  private lastReportAt = 0;

  private report(now = false): void {
    if (now) {
      clearTimeout(this.reportTimer);
      this.reportTimer = undefined;
    }
    if (this.reportTimer) return;
    this.reportTimer = setTimeout(() => {
      this.reportTimer = undefined;
      const state = this.state();
      if (this.toastPending && state.phase !== 'scanning' && (this.running || state.phase === 'error')) {
        this.toastPending = false;
        const n = state.hidden;
        const verb = this.hello?.highlightOnly ? 'marked' : 'hidden';
        this.toast?.show(
          state.phase === 'error'
            ? `Winnow couldn’t check this page: ${state.error ?? 'model error'}`
            : n
              ? `Winnow: ${n} ${n === 1 ? 'ad' : 'ads'} ${verb}`
              : 'Winnow: no ads found',
          4000,
        );
      }
      if (this.hello?.debug && this.latencies.length) {
        state.latencies = this.latencies.splice(0);
      }
      // A page that keeps changing (a ticker, a clock) calls this several times a second; the
      // service worker hears only real changes, plus one every 30 s (reviewer, L9).
      const key = JSON.stringify(state);
      if (!now && !state.latencies && key === this.lastReport && Date.now() - this.lastReportAt < 30000) return;
      this.lastReport = key;
      this.lastReportAt = Date.now();
      void this.send({ type: 'report', docId: this.docId, state });
    }, now ? 0 : 150);
  }
}

// One instance per document and build. After an extension update the old copy is orphaned
// (its messages fail); the new copy tells it to stand down and takes over.
if (window.__winnowLoaded !== BUILD) {
  if (window.__winnowLoaded) dispatchEvent(new Event('winnow-takeover'));
  // The picker's capture listeners go first, before any script of the page (round 9, F4).
  if (window === window.top) installPickerGate();
  window.__winnowLoaded = BUILD;
  void new Winnow().init();
}

/**
 * Round 7: `list` is a slider of look-alike tiles (same tag and classes as `shown`), and every
 * tile but `shown` is out of the slider's view (clipped by an ancestor that hides overflow)
 * and carries the disclosure word `label` itself.
 */
const EARLY_SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'svg', 'TEXTAREA', 'SELECT', 'HEAD', 'IFRAME']);

/**
 * Elements holding a short text that may be a strong disclosure label (round 9, F10): a walk
 * over text nodes, scripts and styles skipped, no style or layout read. A text over 80
 * characters is a sentence, not a label.
 */
function earlyLabels(roots: Element[]): Element[] {
  const out = new Set<Element>();
  for (const root of roots) {
    if (!root.isConnected) continue;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(n: Node) {
        if (n.nodeType === Node.ELEMENT_NODE) return EARLY_SKIP.has((n as Element).tagName) || isOwnUi(n as Element) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    for (let t = w.nextNode() as Text | null; t; t = w.nextNode() as Text | null) {
      const d = t.data;
      if (d.length > 200) continue;
      const s = d.trim();
      if (!s || s.length > 80 || !mayBeStrongLabel(s)) continue;
      if (t.parentElement) out.add(t.parentElement);
      if (out.size > 200) return [...out];
    }
  }
  return [...out];
}

/**
 * The part of the page around a label that discovery looks at: as far up as a unit can reach
 * (a shop's result item is 17 levels above its label), never <body>, and never a column of the
 * page (many children, or taller than two windows).
 */
function unitRoot(el: Element): Element {
  let r = el;
  for (let i = 0; i < 24; i++) {
    const p = r.parentElement;
    if (!p || p === document.body || p === document.documentElement) break;
    if (p.childElementCount > 40 || p.getBoundingClientRect().height > innerHeight * 2) break;
    r = p;
  }
  return r;
}

/** The page is still arriving and this element's end has not: what follows may still go into it. */
function stillOpen(el: Element): boolean {
  if (document.readyState !== 'loading') return false;
  for (let n: Node | null = el; n && n !== document.body; n = n.parentNode) if (n.nextSibling) return false;
  return true;
}
/** Text of its own and links to the site itself: what would make a box more than an advert. */
function contentOf(el: Element): { text: number; links: number } {
  let links = 0;
  for (const a of el.querySelectorAll<HTMLAnchorElement>('a[href]')) if (sameSite(a.hostname, location.hostname)) links++;
  return { text: solid(el), links };
}
/** Bound the wait for a report so that a missing frame does not stall the scan. */
const FRAME_WORD_MS = 1300;
// A headline fits even in a narrow banner. Only ignore tracking pixels.
function unseenFrame(el: Element): boolean {
  for (const f of el.matches('iframe,frame') ? [el] : el.querySelectorAll('iframe,frame')) {
    const self = frameSelves.get(f);
    if (self && (!self.early || self.quiet)) continue;
    const b = box(f);
    if (b.w >= 16 && b.h >= 12) return true;
  }
  return false;
}

/** Characters of text, whitespace aside (arrow buttons and empty overlays carry only spacing). */
function solid(el: Element): number {
  return (el.textContent ?? '').replace(/\s+/g, '').length;
}

function sliderOfLabelled(list: Element, shown: Element, label: string): boolean {
  const word = label.trim().toLowerCase();
  if (!word) return false;
  const sig = (e: Element) => `${e.tagName}|${typeof e.className === 'string' ? e.className.trim().split(/\s+/).slice(0, 2).join(' ') : ''}`;
  const mine = sig(shown);
  const kids = [...list.children].filter((c) => !['SCRIPT', 'STYLE', 'TEMPLATE'].includes(c.tagName));
  if (kids.length < 2 || kids.length > 24) return false;
  // The view: the nearest ancestor (the list or above, up to 4 levels) that clips its overflow.
  let view: Element | null = null;
  for (let p: Element | null = list, i = 0; p && i < 5; p = p.parentElement, i++) {
    const cs = getComputedStyle(p);
    if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
      view = p;
      break;
    }
  }
  const vb = view ? box(view) : null;
  let others = 0;
  for (const k of kids) {
    if (k === shown) continue;
    if (sig(k) !== mine) return false;
    // Hidden by Winnow itself (a sibling ad unit judged on its own), not scrolled out of view:
    // a list of separate units, which mergeAdLists() handles when all of them are ads.
    if (k.hasAttribute(STATE_ATTR) || k.querySelector(`[${STATE_ATTR}]`)) return false;
    const kb = box(k);
    const kcs = getComputedStyle(k);
    // A crossfade reel stacks its tiles and shows one: the rest are transparent or invisible.
    const rendered = kb.w > 0 && kb.h > 0 && parseFloat(kcs.opacity) >= 0.05 && kcs.visibility !== 'hidden';
    // Without a clipping view only tiles that are not rendered at all count as out of view.
    const inView = rendered && (!vb || (kb.x < vb.x + vb.w && kb.x + kb.w > vb.x && kb.y < vb.y + vb.h && kb.y + kb.h > vb.y));
    if (inView) return false;
    // A headline about a sponsored walk, or an article containing "ad",
    // cannot make an unseen slide a copy of the exposed advertisement.
    const links = k.querySelectorAll('a[href]');
    if (!links.length || siteControl(k) ||
        k.querySelector('button, input, select, textarea, summary, details, [role=button], [role=switch], [role=status], [role=alert], [aria-live], [aria-haspopup], [aria-controls], [contenteditable]')) return false;
    // Check independent controls even on a slide that the site has not
    // drawn yet. A sponsor credit can be a span inside the paid link.
    const fields = k.querySelectorAll('*');
    if (fields.length > 250 || [...fields].some(el => siteControl(el) &&
        !(el.matches('span[role=link]') && el.closest('a[href][rel~="sponsored" i]')))) return false;
    const badges = k.querySelectorAll('span, small, b, strong, div, p');
    if (badges.length > 80 || ![...badges].some(e => {
      if (e.childElementCount || e.closest('h1, h2, h3, h4, h5, h6, [role=heading]') ||
          e.textContent?.trim().toLowerCase() !== word) return false;
      const a = e.closest('a');
      return !a || (a.matches('a[href][rel~="sponsored" i]') && a.textContent?.trim().toLowerCase() === word);
    })) return false;
    for (const a of links) {
      if (!(a instanceof HTMLAnchorElement) || !/^https?:$/.test(a.protocol) || sameSite(a.hostname, location.hostname)) return false;
    }
    const texts = document.createTreeWalker(k, NodeFilter.SHOW_TEXT);
    for (let t = texts.nextNode(); t; t = texts.nextNode()) {
      const value = t.textContent?.trim();
      if (!value || t.parentElement?.closest('a[href],script,style,template')) continue;
      // Some paid reels include an Undo line beside every tile's own
      // removal control, outside the linked title and picture.
      if (/^undo$/i.test(value) && k.querySelector('[title="Remove this item" i]') &&
          !k.querySelector('a[href]:not([rel~="sponsored" i])')) continue;
      if (value.toLowerCase() !== word && /[\p{L}\p{N}]/u.test(value)) return false;
    }
    others++;
  }
  return others >= 1;
}

/** A plain name for something the user hid: kind, then its heading or first words, else place and size. */
function pickedName(el: Element, popup = false): string {
  const tag = el.tagName.toLowerCase();
  const role = el.getAttribute('role') ?? '';
  const b = el.getBoundingClientRect();
  const kind =
    tag === 'dialog' || role === 'dialog' || role === 'alertdialog' ? 'Dialog'
    : popup ? 'Pop-up'
    : /^h[1-6]$/.test(tag) || role === 'heading' ? 'Headline'
    : tag === 'button' || role === 'button' ? 'Button'
    : tag === 'img' || tag === 'picture' || tag === 'svg' ? 'Picture'
    : tag === 'iframe' ? 'Embedded frame'
    : tag === 'video' ? 'Video'
    : tag === 'nav' ? 'Navigation'
    : tag === 'form' ? 'Form'
    : tag === 'a' ? 'Link'
    : getComputedStyle(el).position === 'fixed' ? 'Floating bar'
    : el.querySelector('h1,h2,h3,h4') && (el.textContent ?? '').length < 400 ? 'Story'
    : 'Section';
  const clean = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim();
  const heading = kind === 'Headline' || kind === 'Button' || kind === 'Link' ? clean((el as HTMLElement).innerText) : clean(el.querySelector('h1,h2,h3,h4,[role=heading]')?.textContent) || clean(el.getAttribute('aria-label'));
  const words = kind === 'Picture' ? clean(el.getAttribute('alt')) : clean((el as HTMLElement).innerText).slice(0, 120);
  const place = b.top + scrollY < 300 ? 'top of page' : b.left > innerWidth * 0.6 ? 'right-hand side' : b.right < innerWidth * 0.4 ? 'left-hand side' : '';
  const name = pickedText({ kind, heading, words, w: b.width, h: b.height, place });
  // Buttons and links in capitals ("CLOSE") read better in sentence case.
  return name.replace(/: ([A-Z][A-Z ]{2,})$/, (_m, w: string) => `: ${w.charAt(0)}${w.slice(1).toLowerCase()}`);
}

/** The element that scrolls `el`: the nearest wrapper with its own scrolled overflow, or the page. */
function scrollerOf(el: Element): Element {
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll|overlay/.test(getComputedStyle(p).overflowY)) return p;
  }
  return document.scrollingElement ?? document.documentElement;
}

/** Inside the window, but scrolled out of its own scrolling wrapper. */
function clippedAway(el: Element, b: DOMRect): boolean {
  const s = scrollerOf(el);
  if (s === document.scrollingElement || s === document.documentElement) return false;
  const v = s.getBoundingClientRect();
  return b.bottom <= v.top || b.top >= v.bottom;
}

/** Text of its own, a picture or control, or a painted box with an edge in view; not the bare room of a column. */
function drawsSomething(el: Element): boolean {
  if (/^(IMG|PICTURE|VIDEO|CANVAS|IFRAME|OBJECT|EMBED|INPUT|BUTTON|SELECT|TEXTAREA|HR)$/.test(el.tagName) || el instanceof SVGElement) return true;
  for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim()) return true;
  const b = el.getBoundingClientRect();
  if ((b.top < 0 || b.top > innerHeight) && (b.bottom < 0 || b.bottom > innerHeight)) return false;
  const cs = getComputedStyle(el);
  return cs.backgroundImage !== 'none' || !/^(transparent|rgba\(.*, 0\))$/.test(cs.backgroundColor) || (cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0);
}

/** Things the reader sees now that move with the page, and where they are. */
function viewRefs(closing: Element): { el: Element; top: number; left: number; width: number }[] {
  const seen = new Map<Element, DOMRect>();
  for (const fy of [0.08, 0.25, 0.4, 0.55, 0.7, 0.85, 0.96]) {
    for (const fx of [0.08, 0.25, 0.4, 0.5, 0.6, 0.75, 0.92]) {
      const el = document.elementFromPoint(innerWidth * fx, innerHeight * fy);
      if (!el || seen.has(el) || isOwnUi(el) || el.contains(closing) || el === document.body || el === document.documentElement || !drawsSomething(el)) continue;
      let pinned = false;
      for (let p: Element | null = el; p && !pinned; p = p.parentElement) pinned = /fixed|sticky/.test(getComputedStyle(p).position);
      if (!pinned) seen.set(el, el.getBoundingClientRect());
    }
  }
  return [...seen].map(([el, b]) => ({ el, top: b.top, left: b.left, width: b.width }));
}
