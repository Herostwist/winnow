/**
 * Round 10 (reviews/fable-interim7d, G1, G3, G6, G8, F19): does the page work, by the reader's
 * own measures? Earlier rounds listed the ways a pop-up can leave a page broken and looked for
 * each; every review found more. This file asks the opposite question: can it be shown that the
 * page works? It takes the text, pictures and controls the reader has in view and asks
 *  - is each of them the topmost thing where it is drawn (shadow roots included), reachable by
 *    the pointer, not inert, not hidden from assistive technology, not blurred, faded or dimmed
 *    by a layer painted over it, click-through or not;
 *  - does a real scroll move them, or is there nothing more to scroll to;
 *  - does CSS allow touch scrolling, and are controls reachable by Tab;
 *  - (proveScroll) does it stay where it was scrolled to.
 * The geometric check restores the scroll in the same task. The snap-back check
 * moves it by two pixels briefly, unless the reader has moved it meanwhile.
 *
 * Generic structure only: positions, sizes, what is drawn. No site names, no class-name lists.
 */
import { composedContains, composedParent } from './composed.ts';
import { inOwnUi } from './dom.ts';

/** A layer at least this share of the window's width and height covers it. */
const FULL_W = 0.9;
const FULL_H = 0.85;
const SKIP = /^(SCRIPT|STYLE|TEMPLATE|LINK|META|HEAD|NOSCRIPT|TITLE|BASE)$/;
const MEDIA = /^(IMG|VIDEO|CANVAS|IFRAME|INPUT|BUTTON|SELECT|TEXTAREA|OBJECT|EMBED|svg)$/;
const MAX_SAMPLES = 48;
/** A wrapper counts as "the page" when it holds at least this share of what the reader sees. */
const SHARE = 0.3;

export type Kind =
  | 'layer' | 'pseudo' | 'shadow' | 'modal' | 'other-popup'
  | 'inert' | 'aria' | 'pointer' | 'blur' | 'faded' | 'touch'
  | 'viewport-lock' | 'box-lock' | 'fixed-wrap' | 'offset' | 'stuck'
  | 'covered' | 'no-content' | 'replacement' | 'keyboard' | 'snap-back';

export interface Problem {
  kind: Kind;
  el?: Element;
  /** The page may simply not be there yet (still loading, still fading in). */
  early?: boolean;
}

export interface PageCheck {
  ok: boolean;
  problems: Problem[];
  /** The wrapper that scrolls the page in place of the window, if any. */
  box: HTMLElement | null;
}

/** The parts of the window an element covers. */
function covers(r: DOMRect): boolean {
  const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
  const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
  return w >= innerWidth * FULL_W && h >= innerHeight * FULL_H;
}

export function windowSized(el: Element): boolean {
  return covers(el.getBoundingClientRect());
}

function rendered(cs: CSSStyleDeclaration): boolean {
  return cs.display !== 'none' && cs.visibility === 'visible' && Number(cs.opacity) > 0.01;
}

/** The opacity a colour ends up with (0 for transparent). */
export function alphaOf(color: string): number {
  if (!color || color === 'transparent') return 0;
  const slash = /\/\s*([\d.]+)(%?)\s*\)$/.exec(color);
  if (slash) return Number(slash[1]) / (slash[2] ? 100 : 1);
  const m = /^rgba\(([^)]+)\)/.exec(color);
  return m ? Number(m[1]!.split(/[ ,]+/).filter(Boolean)[3] ?? 1) : 1;
}

/** A canvas over the window draws something over a good part of it (confetti does not). */
function canvasDraws(c: HTMLCanvasElement): boolean {
  try {
    const s = document.createElement('canvas');
    s.width = s.height = 24;
    const g = s.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(c, 0, 0, 24, 24);
    const d = g.getImageData(0, 0, 24, 24).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]! > 24) n++;
    return n > (24 * 24) / 4;
  } catch {
    return true; // cannot be read: cannot be shown to be clear
  }
}

/** The element itself draws something that would dim, tint, cover or blur what is under it. */
export function paints(el: Element, cs: CSSStyleDeclaration = getComputedStyle(el)): boolean {
  if (cs.backdropFilter && cs.backdropFilter !== 'none') return true;
  if (el instanceof HTMLCanvasElement) return canvasDraws(el);
  if (/^(IMG|VIDEO|IFRAME|OBJECT|EMBED)$/.test(el.tagName)) return true;
  if (el instanceof SVGSVGElement && el.querySelector('path, rect, image, circle, ellipse, polygon, use')) return true;
  if (cs.backgroundImage !== 'none') {
    // A very light texture or a faint edge gradient that lets clicks through
    // is decoration. Unknown or strong fills still need the full check.
    if (cs.pointerEvents === 'none' && alphaOf(cs.backgroundColor) * Number(cs.opacity) < 0.1) {
      if (Number(cs.opacity) <= 0.1) return false;
      if (/^radial-gradient\(/.test(cs.backgroundImage) && !/url\(|\), [\w-]+gradient\(/.test(cs.backgroundImage)) {
        const stops = cs.backgroundImage.match(/rgba?\([^)]+\)/g);
        if (stops && stops.length >= 2 && stops.every((color) => alphaOf(color) * Number(cs.opacity) < 0.15)) return false;
      }
    }
    return true;
  }
  return alphaOf(cs.backgroundColor) * Number(cs.opacity) > 0.02;
}

/** The nearest element an absolutely positioned one is placed against, or null for the page. */
function placedIn(el: Element): Element | null {
  for (let p = composedParent(el); p && p !== document.body && p !== document.documentElement; p = composedParent(p)) {
    const cs = getComputedStyle(p);
    if (cs.position !== 'static' || cs.transform !== 'none') return p;
  }
  return null;
}

/**
 * Drawn over the page rather than in it: fixed, or absolute and placed against the page itself
 * (an overlay inside a page section, such as the caption over a large picture, is that section's).
 */
export function floats(el: Element, cs: CSSStyleDeclaration = getComputedStyle(el)): boolean {
  const f = document.fullscreenElement;
  if (f && (el === f || composedContains(el, f))) return false;
  if (cs.position === 'fixed') return true;
  if (cs.position !== 'absolute') return false;
  const p = placedIn(el);
  if (!p) return true;
  const pcs = getComputedStyle(p);
  if (pcs.position === 'fixed') return false; // part of that floating element
  return p.getBoundingClientRect().height >= Math.max(document.documentElement.scrollHeight, innerHeight) * 0.9;
}

interface Floating {
  el: Element;
  cs: CSSStyleDeclaration;
  rect: DOMRect;
  covers: boolean;
  /** Characters shown in it, controls and pictures in it, and page marks (a main part, articles, a page heading). */
  text: number;
  controls: number;
  marks: number;
}

/** One walk over everything drawn, open shadow roots included. */
interface Survey {
  floating: Floating[];
  /** Things in view the reader would read or press. */
  samples: { el: Element; r: DOMRect }[];
  pseudo: Element[];
  shadows: Element[];
  modals: Element[];
  text: number;
  marks: number;
}

/** A ::before or ::after that spans the window over the page. */
function pseudoCovers(el: Element): boolean {
  for (const p of ['::before', '::after']) {
    const cs = getComputedStyle(el, p);
    if (cs.content === 'none' || cs.content === 'normal' || !rendered(cs)) continue;
    if (cs.position !== 'fixed' && cs.position !== 'absolute') continue;
    if (Number(cs.zIndex) < 0) continue; // under the text: a background
    if (parseFloat(cs.width) < innerWidth * FULL_W || parseFloat(cs.height) < innerHeight * FULL_H) continue;
    const draws = (cs.backdropFilter && cs.backdropFilter !== 'none') || cs.backgroundImage !== 'none' || alphaOf(cs.backgroundColor) * Number(cs.opacity) > 0.02;
    if (!draws && cs.pointerEvents === 'none') continue;
    if (cs.position === 'absolute') {
      // Placed in one section of the page: that section's own decoration.
      const home = getComputedStyle(el).position !== 'static' ? el : placedIn(el);
      if (home && home.getBoundingClientRect().height < Math.max(document.documentElement.scrollHeight, innerHeight) * 0.9) continue;
    }
    return true;
  }
  return false;
}

/** A shadow or outline spread over the whole window: a dimmer drawn around a box. */
function wideShadow(cs: CSSStyleDeclaration): boolean {
  const far = Math.max(innerWidth, innerHeight) * 0.45;
  if (parseFloat(cs.outlineWidth) > far && cs.outlineStyle !== 'none') return true;
  if (cs.boxShadow === 'none' || cs.boxShadow.includes('inset')) return false;
  for (const m of cs.boxShadow.matchAll(/(-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px/g)) if (Number(m[4]) + Number(m[3]) / 2 > far) return true;
  return false;
}

function survey(): Survey {
  const out: Survey = { floating: [], samples: [], pseudo: [], shadows: [], modals: [], text: 0, marks: 0 };
  const visit = (el: Element): { text: number; controls: number; marks: number } => {
    const sum = { text: 0, controls: 0, marks: 0 };
    if (SKIP.test(el.tagName) || inOwnUi(el)) return sum;
    // A modal dialog blocks the page even while it is not drawn.
    if (el instanceof HTMLDialogElement && el.open && isModal(el)) out.modals.push(el);
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || Number(cs.opacity) <= 0.01) return sum;
    const seen = rendered(cs);
    let own = 0;
    for (const n of el.childNodes) if (n.nodeType === Node.TEXT_NODE) own += (n.nodeValue ?? '').replace(/\s+/g, '').length;
    const control = MEDIA.test(el.tagName) || (el.tagName === 'A' && el.hasAttribute('href'));
    if (seen) {
      sum.text += own;
      if (pseudoCovers(el)) out.pseudo.push(el);
      if (wideShadow(cs)) out.shadows.push(el);
      if (own > 1 || control) {
        const r = el.getBoundingClientRect();
        if (r.width > 4 && r.height > 4) {
          if (control) sum.controls++;
          if (r.bottom > 2 && r.top < innerHeight - 2 && r.right > 2 && r.left < innerWidth - 2) out.samples.push({ el, r });
        }
      }
      if (el.matches('main, [role=main], article, h1') && el.getClientRects().length) sum.marks++;
    }
    if (el.tagName !== 'svg') {
      for (const root of el.shadowRoot ? [el.shadowRoot, el] : [el]) {
        for (const c of root.children) {
          const s = visit(c);
          sum.text += s.text;
          sum.controls += s.controls;
          sum.marks += s.marks;
        }
      }
    }
    if (seen && el !== document.body && (cs.position === 'fixed' || cs.position === 'absolute')) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && floats(el, cs)) out.floating.push({ el, cs, rect, covers: covers(rect), ...sum });
    }
    return sum;
  };
  if (document.body) ({ text: out.text, marks: out.marks } = visit(document.body));
  return out;
}

/** Everything drawn at a point, topmost first, through open shadow roots; Winnow's own layers aside. */
export function stackAt(x: number, y: number): Element[] {
  const list = document.elementsFromPoint(x, y).filter((e) => !inOwnUi(e));
  for (let top = list[0], i = 0; top?.shadowRoot && i < 30; i++) {
    const root: ShadowRoot = top.shadowRoot;
    const inner = root.elementsFromPoint(x, y).filter((e) => e.getRootNode() === root && !inOwnUi(e));
    if (!inner.length) break;
    list.unshift(...inner);
    top = inner[0];
  }
  return list;
}

/**
 * A floating element that is the page itself (an app drawn in a fixed frame, a page pinned in
 * place as a scroll lock), not something over it: the page's main part is in it and nowhere
 * else, or most of the words are.
 */
function isPage(f: { text: number; marks: number; rect: DOMRect }, all: { text: number; marks: number }): boolean {
  // Smaller than the window: a box over a page with little else on it, however much it says.
  if (f.rect.height < innerHeight * FULL_H) return false;
  const rest = all.text - f.text;
  const marks = all.marks - f.marks;
  if (marks === 0 && f.marks > 0) return f.text >= rest * 0.5;
  if (marks === 0) return f.text >= Math.max(40, all.text * 0.6);
  return f.marks > marks && f.text >= all.text * 0.6;
}

function isModal(d: Element): boolean {
  try {
    return d.matches(':modal');
  } catch {
    return false;
  }
}

/** The floating thing an element belongs to, page-in-a-frame aside: what lies over the page there. */
function overlayOf(el: Element, over: Map<Element, Floating>): Floating | null {
  let found: Floating | null = null;
  for (let a: Element | null = el; a; a = composedParent(a)) found = over.get(a) ?? found;
  return found;
}

/** Hit tests skip click-through effects. Leave their styles untouched:
 * a visible, window-sized effect above the page may be a dimmer. */
function inFront(el: Element, pts: { x: number; y: number; el: Element }[]): boolean {
  const cs = getComputedStyle(el);
  if (cs.pointerEvents === 'none') return !(Number(cs.zIndex) < 0);
  return pts.some((p) => composedContains(el, stackAt(p.x, p.y)[0] ?? document.body));
}

/** Another pop-up of the site's, in the middle of the window: its layers belong to it. */
function boxInTheMiddle(s: Survey): Floating | null {
  const [x, y] = [innerWidth / 2, innerHeight / 2];
  for (const f of s.floating) {
    if (f.covers || isPage(f, s)) continue;
    if (f.rect.left > x || f.rect.right < x || f.rect.top > y || f.rect.bottom < y) continue;
    if (f.rect.width * f.rect.height < innerWidth * innerHeight * 0.02) continue;
    if (f.text >= 8 || f.controls) return f;
  }
  return null;
}

const clipped = (o: string) => o === 'hidden' || o === 'clip';
const rolls = (o: string) => o === 'auto' || o === 'scroll' || o === 'overlay';

function viewportLocked(): boolean {
  const html = getComputedStyle(document.documentElement).overflowY;
  if (html !== 'visible') return clipped(html);
  return !!document.body && clipped(getComputedStyle(document.body).overflowY);
}

let probingUntil = 0;
/** Winnow is moving the page itself to test it: not the reader scrolling. */
export function isProbing(): boolean {
  return performance.now() < probingUntil;
}
function probing(ms: number): void {
  probingUntil = Math.max(probingUntil, performance.now() + ms);
}

const instant = 'instant' as ScrollBehavior;
/** Where the page is scrolled to, in the window or in the wrapper that scrolls it. */
const placeOf = (box: HTMLElement | null) => (box ? box.scrollTop : scrollY);
function moveTo(box: HTMLElement | null, top: number): void {
  if (box) box.scrollTo({ top, behavior: instant });
  else scrollTo({ top, left: scrollX, behavior: instant });
}

/** Does anything lie over the page now? Cheap enough to ask while the pointer moves. */
export function checkPage(opts: { scroll?: boolean } = {}): PageCheck {
  const problems: Problem[] = [];
  const add = (kind: Kind, el?: Element, early?: boolean) => {
    if (!problems.some((p) => p.kind === kind && p.el === el)) problems.push({ kind, ...(el ? { el } : {}), ...(early ? { early } : {}) });
  };
  const done = (box: HTMLElement | null = null): PageCheck => ({ ok: !problems.length, problems, box });
  if (!document.body) {
    add('no-content', undefined, true);
    return done();
  }
  // In full screen the browser itself shows one element and stops the page scrolling (F14).
  if (document.fullscreenElement) return done();
  try {
    for (const p of document.querySelectorAll('[popover]')) {
      if (!inOwnUi(p) && p.matches(':popover-open') && alphaOf(getComputedStyle(p, '::backdrop').backgroundColor) > 0.02) add('modal', p);
    }
  } catch {
    /* :modal or :popover-open unsupported */
  }
  const s = survey();
  for (const m of s.modals) add('modal', m);
  const over = new Map<Element, Floating>();
  for (const f of s.floating) if (!isPage(f, s)) over.set(f.el, f);
  for (const el of s.pseudo) if (!overlayOf(el, over)) add('pseudo', el);
  // In the page itself such a shadow is a band of colour across a section, clipped to it.
  for (const el of s.shadows) if (overlayOf(el, over) && getComputedStyle(el).clipPath === 'none') add('shadow', el);

  // What the reader has in view, the page's own: evenly taken from top to bottom.
  const own = s.samples.filter((x) => !overlayOf(x.el, over) && x.el !== document.body);
  own.sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
  const step = Math.max(1, own.length / MAX_SAMPLES);
  const pts: { el: Element; x: number; y: number }[] = [];
  for (let i = 0; i < own.length; i += step) {
    const { el, r } = own[Math.floor(i)]!;
    const x = (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2;
    const y = (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2;
    pts.push({ el, x, y });
  }
  if (!pts.length) {
    // A page still arriving, or one whose content cannot be seen at all.
    add('no-content', undefined, document.readyState !== 'complete' || s.text < 20);
    for (const f of over.values()) if (f.covers && (f.cs.pointerEvents !== 'none' || paints(f.el, f.cs))) add('layer', f.el);
    return done();
  }

  // A working navigation link says nothing about controls in the article.
  // Refuse a whole section taken out of the tab order, including a group of
  // disabled native controls. Never try to enable one on the reader's behalf.
  const controls = own.filter(({ el }) => el.matches('a[href], button, input, textarea, select'));
  const reachable = ({ el }: { el: Element }) => (el as HTMLElement).tabIndex >= 0 && !el.matches(':disabled');
  if (controls.length && !controls.some(reachable) && (controls.length > 1 || controls[0]!.el.hasAttribute('tabindex'))) add('keyboard');
  const groups = new Map<Element, { total: number; reachable: number; actions: number; usableActions: number }>();
  for (const item of controls) {
    // Controls in unmarked reading columns often share a main with working
    // navigation. Track the local block too. A working link cannot establish
    // whether any of the fields and buttons in that block are usable.
    const section = item.el.closest('article, main, [role=main], [role=article], section');
    const block = item.el.parentElement?.closest('div');
    for (const group of new Set([section, block])) {
      if (!group || (group === block && section && !section.contains(group))) continue;
      const count = groups.get(group) ?? { total: 0, reachable: 0, actions: 0, usableActions: 0 };
      count.total++;
      if (reachable(item)) count.reachable++;
      if (!item.el.matches('a')) {
        count.actions++;
        if (reachable(item)) count.usableActions++;
      }
      groups.set(group, count);
    }
  }
  for (const [group, count] of groups) {
    if ((count.total < 2 || count.reachable) && (count.actions < 2 || count.usableActions)) continue;
    // A labelled opt-in immediately before a disabled set of fields is
    // itself a way into that set. Never check it or enable those fields.
    if (conditionalFields(group)) continue;
    // A working link outside the section cannot establish why its controls
    // are disabled. Only exempt a self-contained unavailable offer if
    // every disabled button actually states that status.
    if (group.matches('section, div') && group.parentElement?.closest('article, [role=article]') &&
        unavailableOffer(group) &&
        !group.querySelector('p, h1, h2, h3, [tabindex], a[href], :enabled') &&
        controls.some(item => !group.contains(item.el) && reachable(item) &&
          item.el.closest('article, [role=article]') === group.closest('article, [role=article]'))) continue;
    add('keyboard', group);
  }

  // Is each of them the topmost thing where it is drawn?
  let clear = 0;
  for (const p of pts) {
    const hit = stackAt(p.x, p.y)[0];
    const f = hit ? overlayOf(hit, over) : null;
    // Nothing but the bare page where the thing is drawn: the pointer does not reach it.
    if (!hit || hit === document.body || hit === document.documentElement) continue;
    // A closed shadow root retargets hit tests to its host, which can be an
    // empty, zero-height element. A hit outside that host is not the page.
    if (!f) {
      const r = hit.getBoundingClientRect();
      if (p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom) clear++;
    }
    else if (f.covers) add('layer', coveringPart(hit!, f, over));
  }
  // Layers that let clicks through but paint over the page, and covers with nothing under the points.
  for (const f of over.values()) {
    if (!f.covers || problems.some((p) => p.kind === 'layer' && p.el === f.el)) continue;
    if (paints(f.el, f.cs) && inFront(f.el, pts)) add('layer', f.el);
  }
  // A site header, a chat button or a cookie bar may lie over some of them, not over most.
  if (clear < Math.max(1, pts.length * 0.4)) add('covered');
  if (problems.some((p) => p.kind === 'layer' || p.kind === 'covered')) {
    const other = boxInTheMiddle(s);
    if (other) add('other-popup', other.el);
  }

  // What its wrappers do to it.
  const holds = new Map<Element, number>();
  for (const p of pts) for (let a: Element | null = p.el; a; a = composedParent(a)) holds.set(a, (holds.get(a) ?? 0) + 1);
  const n = pts.length;
  const most = (el: Element) => (holds.get(el) ?? 0) >= n * SHARE;
  const found: Record<'inert' | 'aria' | 'pointer' | 'blur' | 'faded' | 'touch', Element[]> = { inert: [], aria: [], pointer: [], blur: [], faded: [], touch: [] };
  for (const [a] of holds) {
    const cs = getComputedStyle(a);
    const up = composedParent(a);
    if (a.hasAttribute('inert')) found.inert.push(a);
    if (a.getAttribute('aria-hidden') === 'true') found.aria.push(a);
    if (cs.pointerEvents === 'none' && (!up || getComputedStyle(up).pointerEvents !== 'none')) found.pointer.push(a);
    if (dulls(cs.filter)) found.blur.push(a);
    if (Number(cs.opacity) < 0.9) found.faded.push(a);
    if (!/auto|manipulation|pan-y|pan-up|pan-down/.test(cs.touchAction)) found.touch.push(a);
  }
  for (const [kind, els] of Object.entries(found) as [keyof typeof found, Element[]][]) {
    const share = (some: Element[]) => pts.filter((p) => some.some((e) => composedContains(e, p.el))).length;
    // Pictures that let clicks through to their card, or that sharpen as they load, one by one,
    // are the page's design too, unless most of what is in view is like that.
    const leaves = kind === 'pointer' || kind === 'blur' || kind === 'faded';
    const wraps = leaves ? els.filter((e) => (holds.get(e) ?? 0) >= Math.max(2, n * 0.15)) : els;
    const total = leaves && share(els) >= n * 0.6 ? share(els) : share(wraps);
    // One picture with its own transparency or one icon hidden from screen readers is the page's design.
    if (total < Math.max(1, n * (kind === 'aria' || kind === 'faded' ? 0.5 : SHARE))) continue;
    for (const el of els) {
      const moving = (kind === 'faded' || kind === 'blur') && !!el.getAnimations?.().some((x) => x.playState === 'running');
      add(kind, el, moving);
    }
  }

  // Does it scroll, or is there nothing more to see?
  const middle = [...pts].sort((a, b) => Math.hypot(a.x - innerWidth / 2, a.y - innerHeight / 2) - Math.hypot(b.x - innerWidth / 2, b.y - innerHeight / 2))[0]!;
  let box: HTMLElement | null = null;
  let held: HTMLElement | null = null;
  let frame: Element | null = null;
  for (let a: Element | null = middle.el; a; a = composedParent(a)) {
    if (a === document.documentElement || !(a instanceof HTMLElement) || !most(a)) continue;
    const cs = getComputedStyle(a);
    // <body>'s own overflow is the window's, unless <html> has one of its own.
    const isWindow = a === document.body && getComputedStyle(document.documentElement).overflowY === 'visible';
    if (!isWindow && a.scrollHeight > a.clientHeight + 2 && a.clientHeight >= innerHeight * 0.6 && a.clientWidth >= innerWidth * 0.5) {
      if (!box && rolls(cs.overflowY)) box = a;
      else if (!held && clipped(cs.overflowY) && a.scrollHeight > a.clientHeight + 40) held = a;
    }
    if (cs.position === 'fixed' && !box && !frame) {
      const r = a.getBoundingClientRect();
      if (r.height > innerHeight + 2 || r.top < -2 || (held && composedContains(a, held))) frame = a;
    }
  }
  const se = document.scrollingElement ?? document.documentElement;
  const windowHasMore = se.scrollHeight > innerHeight + 2;
  let scrolls = false;
  if (windowHasMore && !viewportLocked()) {
    scrolls = opts.scroll === false || reallyMoves(null, pts, over, add);
    if (scrolls) box = null;
  }
  // The window moves a little, but the text itself is cut off by a wrapper the height of the window.
  if (scrolls && held && se.scrollHeight - innerHeight < Math.min(innerHeight * 0.5, (held.scrollHeight - held.clientHeight) * 0.25)) scrolls = false;
  if (!scrolls && box) scrolls = opts.scroll === false || reallyMoves(box, pts, over, add);
  if (!scrolls) {
    if (frame) add('fixed-wrap', frame);
    else if (windowHasMore && viewportLocked()) add('viewport-lock');
    else if (held && !box) add('box-lock', held);
    else if (windowHasMore || box) add('stuck');
  }
  // Content pushed up out of reach (a scroll lock that fakes the place with a negative offset).
  for (const a of holds.keys()) {
    if (!most(a) || a === frame || a === box || a === document.documentElement) continue;
    const inBox = box && box !== a && composedContains(box, a);
    const top = a.getBoundingClientRect().top + (inBox ? box!.scrollTop - box!.getBoundingClientRect().top : scrollY);
    if (top < -40) {
      add('offset', a);
      break;
    }
  }
  return done(box);
}

/** The layer itself: the innermost covering element around what was hit. */
function coveringPart(hit: Element, f: Floating, over: Map<Element, Floating>): Element {
  for (let a: Element | null = hit; a; a = composedParent(a)) {
    if (over.get(a)?.covers) return a;
    if (a === f.el) break;
  }
  return f.el;
}

/** A filter that takes the page away from the reader (a dark theme's inversion does not). */
function dulls(filter: string): boolean {
  if (!filter || filter === 'none') return false;
  // SVG filter chains can blur or dim just like CSS filters.
  if (filter.includes('url(')) return true;
  const num = (name: string, unit = '') => {
    const m = new RegExp(`${name}\\(([\\d.]+)${unit}`).exec(filter);
    return m ? Number(m[1]) : null;
  };
  return (num('blur', 'px') ?? 0) > 0.4 || (num('brightness') ?? 1) < 0.9 || (num('opacity') ?? 1) < 0.9 || (num('contrast') ?? 1) < 0.6;
}

/** A native snap scroller can ignore a tiny move or advance a whole screen.
 * Leave it where it is and observe the reader's own attempt instead. */
function nativeSnap(box: HTMLElement | null): boolean {
  const scroller = box ?? document.scrollingElement ?? document.documentElement;
  return /^(?:y|both|block)(?: |$)/.test(getComputedStyle(scroller).scrollSnapType);
}

/** Scroll for real, look again from there, and put it back before anything is drawn. */
function reallyMoves(box: HTMLElement | null, pts: { el: Element; x: number; y: number }[], over: Map<Element, Floating>, add: (k: Kind, el?: Element) => void): boolean {
  if (nativeSnap(box)) return true;
  // A header, a menu or an advert that stays in place while the page moves says nothing here.
  const stays = (el: Element) => {
    for (let a: Element | null = el; a && a !== box && a !== document.body; a = composedParent(a)) if (/fixed|sticky/.test(getComputedStyle(a).position)) return true;
    return false;
  };
  const moving = pts.filter((p) => !stays(p.el));
  if (moving.length) pts = moving;
  const y = placeOf(box);
  const max = box ? box.scrollHeight - box.clientHeight : (document.scrollingElement ?? document.documentElement).scrollHeight - innerHeight;
  probing(120);
  for (const d of [Math.min(4, max - y), -Math.min(4, y)]) {
    if (Math.abs(d) < 1) continue;
    const tops = pts.map((p) => p.el.getBoundingClientRect().top);
    moveTo(box, y + d);
    const went = placeOf(box) - y;
    const moved = Math.abs(went) >= 1 && pts.filter((p, i) => Math.abs(p.el.getBoundingClientRect().top - tops[i]! + went) < 2).length >= pts.length * SHARE;
    if (moved) {
      for (const fx of [0.15, 0.5, 0.85]) {
        for (const fy of [0.3, 0.6, 0.85]) {
          const hit = stackAt(innerWidth * fx, innerHeight * fy)[0];
          const f = hit ? overlayOf(hit, over) : null;
          if (f?.covers) add('layer', coveringPart(hit!, f, over));
        }
      }
    }
    moveTo(box, y);
    if (moved) return true;
  }
  return false;
}

const frames = (timeoutMs = 120) => new Promise<void>((done) => {
  const t = setTimeout(done, timeoutMs); // a window in the background draws no frames
  requestAnimationFrame(() => requestAnimationFrame(() => {
    clearTimeout(t);
    done();
  }));
});
export { frames as twoFrames };

/** A site may snap the page back on a timer. Never dispatch artificial input:
 * even untrusted wheel events can zoom maps or move a picture strip. */
export async function proveScroll(box: HTMLElement | null, first: boolean): Promise<Problem | null> {
  if (document.fullscreenElement) return null;
  const se = box ?? document.scrollingElement ?? document.documentElement;
  const max = se.scrollHeight - (box ? box.clientHeight : innerHeight);
  if (max < 2 || nativeSnap(box)) return null;
  const start = placeOf(box);
  probing(450);
  moveTo(box, start + (start + 2 <= max ? 2 : -2));
  const at = placeOf(box);
  if (first) await new Promise((resolve) => setTimeout(resolve, 300));
  else await frames();
  const now = placeOf(box);
  if (Math.abs(now - at) < 0.6) moveTo(box, start);
  else if (Math.abs(now - start) < 0.6) return { kind: 'snap-back' };
  return null;
}

function conditionalFields(group: Element): boolean {
  if (!group.matches('div, fieldset') || !group.querySelector('input:disabled, select:disabled, textarea:disabled') ||
      group.querySelector(':enabled, a[href], [tabindex]')) return false;
  const label = group.previousElementSibling;
  if (!(label instanceof HTMLLabelElement)) return false;
  const gate = label.control;
  return !!gate?.matches('input[type=checkbox]:enabled') &&
    (label.contains(gate) || label.previousElementSibling === gate) &&
    gate.tabIndex >= 0 && !!gate.getClientRects().length;
}

const unavailable = (button: Element): boolean =>
  /^(?:sold out|fully booked|out of stock|unavailable|currently unavailable)[.!]?$/i.test(
    (button.textContent ?? '').trim().replace(/\s+/g, ' '));

/** Native fields where ordinary typing should be possible. Opening a
 * suggestion list does not change the underlying field's input type. */
export function textField(el: Element): el is HTMLInputElement | HTMLTextAreaElement {
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement &&
    ['text', 'search', 'email', 'url', 'tel', 'number'].includes(el.type));
}

/** A visible labelled field can be the only control disabled by a modal.
 * Exclude conditional groups and fields deliberately outside the Tab order. */
function blockedField(el: Element): boolean {
  if (!(textField(el) || el instanceof HTMLSelectElement) ||
      !el.matches(':disabled') || el.tabIndex !== 0 ||
      (!el.labels?.length && !el.matches('[aria-label], [aria-labelledby], [placeholder]')) ||
      el.closest('[inert], [aria-hidden=true], [aria-busy=true], [aria-disabled=true]')) return false;
  const group = el.closest('form, fieldset') ?? el.parentElement;
  if (!group || conditionalFields(group) || unavailableOffer(group)) return false;
  // A modal can disable a whole fieldset. Leave genuinely conditional
  // fieldsets alone when the form offers an enabled choice to unlock them.
  const scope = el.closest('fieldset:disabled') ? el.closest('form') ?? group : group;
  if (scope.querySelector(':enabled:is([type=checkbox], [type=radio], [required], select)')) return false;
  return el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
}

/** Look only between the actual stops of a short, ordinary Tab step. A
 * disabled field never receives focus, so no focus event reports the loss. */
export function skippedField(from: Element, to: Element, reverse: boolean): boolean {
  if (from === to || inOwnUi(from) || !from.isConnected || !to.isConnected ||
      (from as HTMLElement).tabIndex > 0 || (to as HTMLElement).tabIndex > 0) return false;
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
  walk.currentNode = from;
  let missed = false;
  for (let i = 0; i < 100; i++) {
    const el = reverse ? walk.previousNode() : walk.nextNode();
    if (!el) break;
    if (el === to) return missed;
    if (!missed && el instanceof Element && blockedField(el)) missed = true;
  }
  return false;
}

/** A lone disabled control is common. Only consider it a possible lock on
 * a real attempt to use it, excluding explicitly unavailable offers. */
export function blockedAction(el: Element): Element | null {
  if (blockedField(el)) return el;
  const button = el.closest('button:disabled, input:is([type=button],[type=submit]):disabled');
  if (!button || unavailable(button) || (button.parentElement && conditionalFields(button.parentElement))) return null;
  // A form can require the user to complete another field first. Inspect
  // only the structure, never the field contents or validation state.
  if (button.closest('form, fieldset')?.querySelector(':enabled:is([required], [type=password], [type=checkbox])')) return null;
  return button;
}

function unavailableOffer(section: Element): boolean {
  const buttons = section.querySelectorAll('button:disabled');
  if (!buttons.length || section.querySelector('input[type=submit], input[type=button], [role=button], form')) return false;
  return [...buttons].every(unavailable);
}
