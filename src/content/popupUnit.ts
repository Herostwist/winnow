/**
 * A site's pop-up is one unit (round 8, N1/N5): the box the reader sees, the dimming layer
 * behind it and the native dialog it may be. This file says which parts belong together and
 * whether the picker should offer the whole or a part; usable.ts says whether the page works,
 * popupHide.ts takes the unit away and makes the page work again, or puts everything back.
 *
 * Generic structure only: positions, sizes, how much a layer holds. No site names, no
 * class-name lists.
 */
import { composedContains, composedParent } from './composed.ts';
import { inOwnUi } from './dom.ts';
import { alphaOf, floats, paints, stackAt, windowSized } from './usable.ts';

export interface PopupUnit {
  /** Whether the pick belongs to a pop-up at all. When false, the rest is empty. */
  popup: boolean;
  /** The display of a fixed, standalone box before its hide, if safe to keep its geometry. */
  display?: string;
  /** The only visible content, in place of the hidden article. */
  replacement?: boolean;
  /** The element that stands for the unit (the rule is saved for it): a modal dialog, the
   *  backdrop layer that holds the box, or the box. */
  main: Element;
  /** What the reader sees as the pop-up: the picker outlines this. */
  box: Element;
  /** Other parts hidden with it: backdrops beside the box. */
  extra: Element[];
  /** Open modal <dialog> elements to close with it. */
  dialogs: HTMLDialogElement[];
}

const isRoot = (e: Element) => e === document.body || e === document.documentElement;

/** The element in full screen, if any: never a pop-up, nor part of one (round 9, F14). */
export function inFullscreen(el: Element): boolean {
  const f = document.fullscreenElement;
  return !!f && (el === f || composedContains(el, f));
}

/** Words shown in an element, open shadow roots included, up to `max` characters. */
function shownText(el: Element, except: Element | null = null, max = 400): number {
  let n = 0;
  const visit = (e: Element): void => {
    if (n > max || e === except || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(e.tagName)) return;
    const cs = getComputedStyle(e);
    if (cs.display === 'none') return;
    if (cs.visibility === 'visible') for (const c of e.childNodes) if (c.nodeType === Node.TEXT_NODE) n += (c.nodeValue ?? '').replace(/\s+/g, '').length;
    for (const c of e.shadowRoot?.children ?? []) visit(c);
    for (const c of e.children) visit(c);
  };
  visit(el);
  return n;
}

/** Pictures, frames, fields and buttons shown in an element, `except` aside. */
function shownThings(el: Element, except: Element | null = null): number {
  let n = 0;
  const visit = (root: Element | ShadowRoot): void => {
    for (const e of root.querySelectorAll('*')) {
      if (except && (e === except || except.contains(e))) continue;
      if (e.shadowRoot) visit(e.shadowRoot);
      if (!e.matches('a[href], button, [role=button], input, select, textarea, img, video, canvas, iframe')) continue;
      const r = e.getBoundingClientRect();
      if (r.width > 4 && r.height > 4 && getComputedStyle(e).visibility === 'visible') n++;
    }
  };
  if (el.shadowRoot) visit(el.shadowRoot);
  visit(el);
  return n;
}

/**
 * A layer with nothing on it that covers the window and either takes the clicks or paints over
 * the page: a dimmer, a blur, an invisible click-catcher. At most a lone close button.
 */
export function isPureLayer(el: Element, except: Element | null = null): boolean {
  if (isRoot(el) || inOwnUi(el) || inFullscreen(el) || /^(SCRIPT|STYLE|LINK|META|TEMPLATE|HEAD)$/.test(el.tagName)) return false;
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility !== 'visible' || Number(cs.opacity) <= 0.01) return false;
  if (!/fixed|absolute/.test(cs.position) || !windowSized(el)) return false;
  // A reader-controlled tint or accessibility layer can otherwise be
  // indistinguishable from the pop-up's dimmer. Respect ID references
  // in the same tree, including a control naming several elements.
  const root = el.getRootNode();
  if (el.id && (root instanceof Document || root instanceof ShadowRoot)) {
    for (const control of root.querySelectorAll('[aria-controls], [aria-owns]')) {
      if (el.contains(control) || except?.contains(control)) continue;
      if (['aria-controls', 'aria-owns'].some(a => control.getAttribute(a)?.split(/\s+/).includes(el.id))) return false;
    }
  }
  // A site's toast container or portal root lets clicks through and paints nothing (round 9, F2).
  if (cs.pointerEvents === 'none' && !paints(el, cs)) return false;
  if (except) return shownText(el, except) <= 20 && shownThings(el, except) <= 1;
  // A separate backdrop must not contain site content. Accept an empty veil,
  // its single close control or a short instruction for dismissing the box.
  if (!(el instanceof HTMLElement) || el.shadowRoot || el.querySelector('nav, a[href], input, textarea, select, img, video, iframe, canvas, h1, h2, h3, [role=heading]')) return false;
  const words = el.innerText.trim().replace(/\s+/g, ' ');
  const buttons = el.querySelectorAll('button, [role=button]');
  if (buttons.length > 1) return false;
  if (!words && !buttons.length) return true;
  const label = buttons[0]?.getAttribute('aria-label') || words;
  if (/^(?:[×✕✖x]|close|dismiss|schließen|fermer|cerrar|chiudi|sluiten|zamknij)$/i.test(label)) return words.length <= 20;
  return !buttons.length && words.length <= 64 && /^(?:click|tap|press) .+ to (?:close|dismiss)[.!]?$/i.test(words);
}

function modalAround(el: Element): HTMLDialogElement | null {
  for (let a: Element | null = el; a; a = composedParent(a)) {
    try {
      if (a instanceof HTMLDialogElement && a.open && a.matches(':modal')) return a;
    } catch {
      return null;
    }
  }
  return null;
}

/** Modal dialogs open at or inside an element. */
function modalsWithin(el: Element): HTMLDialogElement[] {
  const out: HTMLDialogElement[] = [];
  for (const d of el instanceof HTMLDialogElement ? [el, ...el.querySelectorAll('dialog')] : [...el.querySelectorAll('dialog')]) {
    try {
      if ((d as HTMLDialogElement).open && d.matches(':modal')) out.push(d as HTMLDialogElement);
    } catch {
      /* :modal unsupported */
    }
  }
  return out;
}

/** Pure layers beside the box: children of every element around it, shadow roots included. */
function layersBeside(box: Element): Element[] {
  const out: Element[] = [];
  let seen = 0;
  for (let a: Element | null = box; a; a = composedParent(a)) {
    const home: ParentNode | null = a.parentNode as ParentNode | null;
    if (!home) break;
    for (const c of home.children) {
      if (seen++ > 3000) return out;
      if (c === a || composedContains(box, c)) continue;
      if (isPureLayer(c)) out.push(c);
      // A component or a bare wrapper that draws only the layer.
      else if (c.childElementCount === 1 && !c.getBoundingClientRect().height && isPureLayer(c.firstElementChild!)) out.push(c.firstElementChild!);
    }
  }
  return out;
}

/**
 * Of those layers, the ones that belong to this box: with two pop-ups stacked, a dimmer under
 * the other pop-up's box is the other one's (round 10, G8).
 */
function ownLayers(box: Element): Element[] {
  const all = layersBeside(box);
  if (all.length < 1) return all;
  const r = box.getBoundingClientRect();
  const stack = stackAt(Math.max(1, Math.min(innerWidth - 2, r.left + r.width / 2)), Math.max(1, Math.min(innerHeight - 2, r.top + r.height / 2)));
  const mine = stack.findIndex((e) => composedContains(box, e));
  const mineBelow = mine < 0 ? 0 : mine;
  let other = Infinity;
  stack.forEach((e, i) => {
    if (i <= mineBelow || i > other || composedContains(box, e) || all.some((l) => composedContains(l, e))) return;
    const f = floatingRoot(e);
    if (f && !windowSized(f) && !composedContains(f, box) && shownText(f) >= 8) other = i;
  });
  return all.filter((l) => {
    const at = stack.findIndex((e) => composedContains(l, e));
    const cs = getComputedStyle(l);
    // A fixed background, film grain or a vignette belongs to the page. An unrelated
    // picture or component is never part of the pick, even if it fills the window.
    if (Number(cs.zIndex) < 0 || cs.backgroundImage !== 'none' || !(l instanceof HTMLElement)
      || l.matches('img, video, iframe, object, embed, canvas') || l.shadowRoot) return false;
    const fill = Number(cs.opacity) * alphaOf(cs.backgroundColor);
    if (cs.pointerEvents !== 'none') {
      if (fill === 1 || at <= mineBelow || at >= other) return false;
      // A background below the article also occurs in elementsFromPoint,
      // but the text would be reached before it if the popup were gone.
      return !stack.slice(mineBelow + 1, at).some((e) => !isRoot(e) && !composedContains(box, e)
        && !composedContains(e, box) && !all.some((layer) => composedContains(layer, e)));
    }
    // A click-through veil needs stronger evidence: a simple translucent fill directly
    // behind its sibling box, with the page itself locked. Otherwise leave it alone.
    // A reading tint may be just as opaque and immediately adjacent.
    // Only infer a dimmer from a dark, near-neutral fill. Unknown colours
    // and tinted filters stay on the page even if that means refusing a pick.
    const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(cs.backgroundColor)?.slice(1).map(Number);
    if (!rgb || Math.max(...rgb) > 64 || Math.max(...rgb) - Math.min(...rgb) > 24) return false;
    const locked = [document.body, document.documentElement].some((e) => /hidden|clip/.test(getComputedStyle(e).overflowY));
    return other === Infinity && locked && fill >= 0.3 && fill < 1 && l.nextElementSibling === box
      && Number(cs.zIndex) + 1 === Number(getComputedStyle(box).zIndex);
  });
}

/** The outermost element around `el` that floats over the page, if any; a page drawn in a floating
 *  frame of its own is not over it, but a pop-up inside that frame is. */
function floatingRoot(el: Element): Element | null {
  let found: Element | null = null;
  for (let a: Element | null = el; a && !isRoot(a); a = composedParent(a)) if (floats(a) && !holdsPage(a)) found = a;
  return found;
}

/** The floating element under the middle of the window, for a pick on the dimmer around it. */
function middleOf(layer: Element): Element | null {
  for (const e of stackAt(innerWidth / 2, innerHeight / 2)) {
    if (e === layer || isRoot(e) || windowSized(e)) continue;
    const f = floatingRoot(e);
    if (f && (composedContains(layer, e) || !windowSized(f))) return e;
    if (!f) return null;
  }
  return null;
}

/** The page's main part is in it: an app drawn in a fixed frame, or a page pinned in place. */
function holdsPage(el: Element): boolean {
  if (el.getBoundingClientRect().height < innerHeight * 0.85) return false;
  const marks = 'main, [role=main], article, h1';
  const shown = (root: ParentNode) => [...root.querySelectorAll(marks)].filter((e) => e.getClientRects().length).length;
  const all = shown(document);
  const inside = shown(el) + (el.matches(marks) ? 1 : 0);
  if (all) return inside > 0 && inside >= all * 0.5 && shownText(el, null, 4000) >= shownText(document.body, el, 4000) * 0.5;
  return shownText(el, null, 4000) >= Math.max(40, shownText(document.body, null, 4000) * 0.6);
}

function replacementWall(picked: Element): Element | null {
  const body = document.body;
  if (!body || !body.contains(picked)) return null;
  let box = picked;
  while (box.parentElement && box.parentElement !== body) box = box.parentElement;
  if (windowSized(box) || !box.querySelector('button, [role=button], input, a[href]') ||
      !box.querySelector('h1, h2, h3, [role=heading]')) return null;
  for (const sibling of body.children) {
    if (sibling === box || inOwnUi(sibling) || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(sibling.tagName)) continue;
    if (sibling.matches('main, article, [role=main]') || sibling.querySelector('main, article, [role=main], h1')) {
      if (getComputedStyle(sibling).display === 'none' && shownText(body, box, 1) === 0 && !shownThings(body, box)) return box;
    }
  }
  return null;
}

/**
 * The pop-up `picked` belongs to, if any. `blocked` says whether the page works while it is
 * there: something that floats and leaves the page working (a cookie bar at the edge, a chat
 * button) is an ordinary item, and one that does not is a pop-up, however it is built.
 */
export function popupUnitFor(picked: Element, blocked: () => boolean): PopupUnit {
  const none: PopupUnit = { popup: false, main: picked, box: picked, extra: [], dialogs: [] };
  if (!picked.isConnected || isRoot(picked) || inFullscreen(picked)) return none;
  let from = picked;
  const modal = modalAround(picked);
  if (windowSized(picked) && !modal && isPureLayer(picked)) {
    const mid = middleOf(picked);
    if (mid) from = mid;
  }
  const root = modal ?? floatingRoot(from);
  if (!root) {
    // A site may replace the entire article with an in-flow message. Treat that
    // message like a wall so a pick or a saved rule cannot leave an empty page.
    const wall = replacementWall(picked);
    return wall ? { ...none, popup: true, main: wall, box: wall, replacement: true } : none;
  }
  if (inFullscreen(root)) return none;
  // The box the reader sees: the largest part around the pick that does not cover the window,
  // and of those the outermost that is drawn as a box.
  let box: Element | null = null;
  let plain: Element | null = null;
  for (let a: Element | null = from; a; a = composedParent(a)) {
    if (windowSized(a)) {
      if (a === root) break;
    } else {
      const r = a.getBoundingClientRect();
      if (r.width * r.height > 0) {
        plain = a;
        const cs = getComputedStyle(a);
        if (a === root || paints(a, cs) || cs.boxShadow !== 'none' || (cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0)) box = a;
      }
    }
    if (a === root) break;
  }
  // A lone button or line of text with a background of its own is a part, not the box.
  const size = (e: Element | null) => (e ? e.getBoundingClientRect().width * e.getBoundingClientRect().height : 0);
  if (!box || size(box) < size(plain) * 0.25) box = plain;
  box ??= root;
  // What goes: the outermost layer that holds the box and nothing else, else the box.
  let main: Element = modal ?? box;
  if (!modal) {
    for (let a: Element | null = composedParent(box); a && !isRoot(a); a = composedParent(a)) {
      if (windowSized(a)) {
        if (isPureLayer(a, box) || (composedContains(a, main) && emptyAround(a, box))) main = a;
      } else if (floats(a) && a.getBoundingClientRect().width > 0 && emptyAround(a, box)) main = a;
      if (a === root) break;
    }
  }
  const extra = ownLayers(main);
  const r = box.getBoundingClientRect();
  const middle = r.left <= innerWidth / 2 && r.right >= innerWidth / 2 && r.top <= innerHeight / 2 && r.bottom >= innerHeight / 2;
  // In the middle of the window, over the text: a pop-up, also where the page still takes clicks.
  const central = middle && getComputedStyle(root).position === 'fixed' && size(box) >= innerWidth * innerHeight * 0.05;
  const popup = !!modal || main !== box || extra.length > 0 || central || (inTheWay(box) && blocked());
  if (!popup) return none;
  const dialogs = modalsWithin(main);
  const style = getComputedStyle(main);
  const fixed = main === box && style.position === 'fixed' && !windowSized(main) && !dialogs.length && main instanceof HTMLElement
    && !main.matches('dialog, [popover], iframe') && style.display !== 'none';
  return { popup: true, main, box, extra, dialogs, ...(fixed ? { display: style.display } : {}) };
}

/** A wrapper around the box that takes clicks or paints, and shows nothing but the box. */
function emptyAround(a: Element, box: Element): boolean {
  const cs = getComputedStyle(a);
  if (cs.pointerEvents === 'none' && !paints(a, cs)) return false;
  return shownText(a, box) <= 20 && shownThings(a, box) <= 1;
}

/** Not a bar along an edge of the window: those leave the page to the reader. */
function inTheWay(box: Element): boolean {
  const r = box.getBoundingClientRect();
  return r.height >= 80 || r.width < innerWidth * 0.6;
}

/**
 * A pop-up that holds content of the site's own (an account panel, a picture viewer, a list of
 * saved stories) rather than one message: several headings, or two or more cards, a table, a
 * player. There the picker offers its parts first, and the whole on "Bigger" (round 10, G2).
 */
export function holdsSiteContent(box: Element): boolean {
  const shown = (e: Element) => {
    const r = e.getBoundingClientRect();
    return r.width > 20 && r.height > 8 && getComputedStyle(e).visibility === 'visible';
  };
  const all = [...box.querySelectorAll('*')].slice(0, 3000);
  if (all.some((e) => e.matches('video, table, nav, [role=tablist], main, article') && shown(e))) return true;
  if (all.filter((e) => e.matches('h1, h2, h3, h4, h5, h6, [role=heading]') && shown(e)).length >= 3) return true;
  let cards = 0;
  for (const e of all) {
    if (/^(BUTTON|INPUT|SELECT|TEXTAREA|A|LABEL)$/.test(e.tagName)) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 100 || r.height < 60 || r.width * r.height > box.clientWidth * box.clientHeight * 0.7) continue;
    const cs = getComputedStyle(e);
    if (cs.boxShadow !== 'none' || (cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0) || (e.tagName === 'LI' && e.querySelector('img, a'))) cards++;
    if (cards >= 2) return true;
  }
  return false;
}

/** A part so large, or so much all there is, that without it only an empty frame would be left. */
export function isAllOf(part: Element, box: Element): boolean {
  if (part === box || composedContains(part, box)) return true;
  const a = part.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  if (a.width * a.height >= b.width * b.height * 0.85) return true;
  return shownText(box, part) === 0 && shownThings(box, part) === 0;
}

/** The pop-up goes with its dimmed background: what the picker's label says. */
export function hasBackground(u: PopupUnit): boolean {
  if (u.extra.some((e) => paints(e))) return true;
  if (u.main !== u.box && paints(u.main)) return true;
  return u.dialogs.length > 0;
}
