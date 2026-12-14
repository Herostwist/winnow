/**
 * "Hide this": the user points at something Winnow missed and hides it on this site.
 *
 * Move the pointer to outline the element under it; ↑/↓ or the bar's Bigger/Smaller buttons widen
 * or narrow the outline to the parent or back; click (or Enter) hides it; Esc cancels.
 *
 * Round 8 (N2), one principle: while the picker is open a transparent layer covers the whole
 * window in the browser's top layer and receives every pointer event. Nothing the user does with
 * the mouse reaches the page or any frame in it. The target is found by looking under the layer
 * (elementsFromPoint, Winnow's own nodes skipped); a frame is one block, outlined and hidden as
 * a whole. The wheel and trackpad still scroll (the scrollable box under the pointer, else the
 * page); they never click. A click acts on what is under the pointer at that moment; a click on
 * the page background, a blank margin or a gap between the items of a list does nothing (H1,
 * N6). A block that covers most of the screen or of the page is refused, with the reason in the
 * bar, unless it is a site's pop-up, which the caller removes as one unit or refuses (N1). With
 * the site's own modal dialog open, the picker lives inside that dialog, so it is not inert (H3).
 *
 * Keyboard alone works too: the picker starts on the block at the centre of the viewport, → / ←
 * move between blocks in document order, staying inside an active modal,
 * ↑/↓ widen or narrow, Enter hides, Esc cancels, and Tab moves between the bar's buttons. When
 * the picker closes, focus goes back to where it was.
 *
 * Also the fingerprints used to remember the user's decisions (src/shared/userRules.ts).
 */
import { box, hostOfUrl, nameTokens, createOwnHost, inOwnUi, shown } from './dom.ts';
import { frameLoaded, isPlayerShell, withCaption } from './caption.ts';
import { composedContains } from './composed.ts';
import { hasBackground, holdsSiteContent, isAllOf, popupUnitFor, type PopupUnit } from './popupUnit.ts';
import { checkPage } from './usable.ts';

/** Structural key: tag, readable class/id names, frame host, size in 40 px steps. */
export function elementShape(el: Element): string {
  const b = box(el);
  const frame = el.matches('iframe') ? el : el.querySelector('iframe');
  const fh = frame ? hostOfUrl(frame.getAttribute('src')) : '';
  return `${el.tagName.toLowerCase()}|${nameTokens(el, 4).sort().join('.')}|${fh}|${Math.round(b.w / 40)}x${Math.round(b.h / 40)}`;
}

const STABLE_CLASS = /^[A-Za-z][A-Za-z_-]{1,30}$/;

function stepOf(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const id = el.id && /^[A-Za-z][\w-]{1,40}$/.test(el.id) && !/\d{3,}/.test(el.id) ? `#${CSS.escape(el.id)}` : '';
  if (id) return `${tag}${id}`;
  const cls = typeof el.className === 'string' ? el.className.split(/\s+/).filter((c) => STABLE_CLASS.test(c)).slice(0, 3) : [];
  const base = cls.length ? `${tag}${cls.map((c) => `.${CSS.escape(c)}`).join('')}` : tag;
  const p = el.parentElement;
  if (!p) return base;
  // Siblings that the step alone would also match (same tag, same classes) are told apart by position.
  const same = [...p.children].filter((c) => c.tagName === el.tagName);
  const clash = same.filter((c) => c === el || cls.every((k) => c.classList.contains(k)));
  return clash.length > 1 ? `${base}:nth-of-type(${same.indexOf(el) + 1})` : base;
}

/**
 * A short structural path (up to 4 steps) that finds this element again on a later visit. An
 * element inside open shadow roots gets the path of each host, joined by ` >>> ` (F11).
 */
export function elementPath(el: Element): string {
  const steps: string[] = [];
  let cur: Element | null = el;
  for (let i = 0; i < 4 && cur && cur !== document.body && cur !== document.documentElement; i++) {
    steps.unshift(stepOf(cur));
    if (cur.id && steps[0]!.includes('#')) break;
    cur = cur.parentElement;
  }
  const root = el.getRootNode();
  const inner = steps.join(' > ');
  return root instanceof ShadowRoot ? `${elementPath(root.host)} >>> ${inner}` : inner;
}

/** Elements matching a path, through open shadow roots for each ` >>> `. */
function queryPath(path: string): Element[] {
  const parts = path.split(' >>> ');
  let scopes: (Document | ShadowRoot)[] = [document];
  let found: Element[] = [];
  for (let i = 0; i < parts.length; i++) {
    found = [];
    for (const sc of scopes) for (const e of sc.querySelectorAll(parts[i]!)) if (found.length < 20) found.push(e);
    if (i < parts.length - 1) scopes = found.map((e) => e.shadowRoot).filter((r): r is ShadowRoot => !!r);
  }
  return found;
}

/** Find elements matching a remembered "Hide this" rule: same path and roughly the same shape. */
export function findPicked(path: string, shape: string): Element[] {
  let els: Element[] = [];
  try {
    els = queryPath(path).slice(0, 20);
  } catch {
    return [];
  }
  const [tag, names] = shape.split('|');
  return els.filter((e) => e.tagName.toLowerCase() === tag && nameTokens(e, 4).sort().join('.') === names && drawn(e));
}

/**
 * The element is drawn: it has an area, or it is a zero-size wrapper (a fixed "modal root")
 * whose children are (round 9, F7: such a rule was never applied again).
 */
function drawn(e: Element): boolean {
  if (box(e).w * box(e).h > 0) return true;
  if (!e.getClientRects().length) return false;
  for (const c of e.children) {
    const r = c.getBoundingClientRect();
    if (r.width * r.height > 0) return true;
  }
  return false;
}

const CLOSED_NOTE = 'Winnow cannot pick inside this part of the page.';

/** Keys the picker acts on: their keypress and keyup are cancelled too. */
const PICKER_KEYS = new Set(['Escape', 'Enter', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

const CSS_TEXT = `
:host { all: initial; }
/* Round 8 (N2): one transparent layer over the whole window, in the browser's top layer, takes
   every pointer event while the picker is open. Nothing reaches the page or any frame. */
.layer { direction: ltr; position: fixed; inset: 0; width: auto; height: auto; max-width: none; max-height: none; margin: 0; padding: 0; border: 0;
  background: transparent; color: inherit; overflow: visible; pointer-events: auto; cursor: crosshair; z-index: 2147483647; }
.box { position: fixed; pointer-events: none; z-index: 2147483647; box-sizing: border-box; border-radius: 4px;
  outline: 2px solid #c0392b; outline-offset: -1px; background: rgba(192, 57, 43, 0.10); }
/* One or two lines at any width down to 320 px (N11): the text above the buttons when narrow. */
.bar { position: fixed; left: 50%; bottom: 16px; top: auto; transform: translateX(-50%); z-index: 2147483647; box-sizing: border-box;
  display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; justify-content: center; width: max-content; max-width: calc(100vw - 16px);
  font: 500 13px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif; color: #fff; background: rgba(24, 30, 28, 0.94); cursor: default;
  padding: 8px 10px 8px 14px; border-radius: 10px; box-shadow: 0 4px 18px rgba(0,0,0,.3); pointer-events: auto; text-align: left; }
.bar .text { flex: 1 1 auto; min-width: 0; }
.bar .btns { display: flex; gap: 6px; flex: none; }
.bar kbd { font: 600 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace; background: rgba(255,255,255,.16); border-radius: 4px; padding: 2px 5px; }
.bar button { all: unset; font: 600 12px/1 system-ui, -apple-system, sans-serif; padding: 6px 10px; border-radius: 6px; cursor: pointer; background: rgba(255,255,255,0.16); color: #fff; }
.bar button:hover { background: rgba(255,255,255,0.28); }
.bar:focus { outline: none; }
.bar button:focus-visible { outline: 2px solid #9fe0c4; outline-offset: 1px; }
.bar.top { top: 16px; bottom: auto; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.note { color: #ffd2a8; font-weight: 600; }
.note:empty { display: none; }
.note:not(:empty) + .keys { display: none; }
.compact { display: none; }
@media (max-width: 560px) { .compact { display: inline; } .bar .keys .more { display: none; } .bar { bottom: 8px; } .bar.top { top: 8px; } }
.label { position: fixed; box-sizing: border-box; width: max-content; max-width: 100vw; z-index: 2147483647; pointer-events: none; font: 600 11px/1 ui-monospace, Menlo, monospace; color: #fff; background: #c0392b; padding: 3px 5px; border-radius: 3px; }
@media print { .layer { display: none !important; } }
`;

/** How a pick was made: the notice puts focus on Undo only after a keyboard pick (N3). */
export interface PickInfo {
  keyboard: boolean;
  /** Where focus was before the picker opened: it goes back there after Undo (N17). */
  returnFocus: HTMLElement | null;
  /** The pick is a pop-up, taken as a whole; or one part of a pop-up (round 10, G2). */
  unit?: PopupUnit;
  part?: boolean;
}

/** What a click would hide: always exactly what is outlined and named (round 10, G2). */
interface Aim {
  el: Element;
  unit: PopupUnit | null;
  part: boolean;
}

/**
 * Round 9 (F4, F13, F15, decision B): every pointer, mouse, touch, click and key event is
 * stopped by capture listeners on `window`, registered when the content script starts (at
 * document start, before any script of the page), so they run before every listener the page
 * has, capture phase included. They do nothing unless the picker is open, and the picker works
 * from them. The wheel is taken too (the picker scrolls the page itself).
 */
const GATED = [
  'pointerdown', 'pointerup', 'pointermove', 'pointerover', 'pointerout', 'pointerenter', 'pointerleave', 'pointercancel',
  'gotpointercapture', 'lostpointercapture',
  'mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave',
  'click', 'auxclick', 'dblclick', 'contextmenu',
  'touchstart', 'touchmove', 'touchend', 'touchcancel',
  'keydown', 'keypress', 'keyup', 'wheel',
  // Round 10 (G7): a site that traps focus in its own field must not hear that it lost it, nor
  // get letters typed while the picker is open.
  'focus', 'blur', 'focusin', 'focusout', 'beforeinput', 'input', 'paste', 'cut', 'drop', 'compositionstart', 'compositionupdate', 'compositionend',
] as const;

/** The open picker, if any (one per document). */
let openPicker: Picker | null = null;
/** Where and when the last pick was made: the rest of that click (a double-click) is swallowed. */
let lastPick: { x: number; y: number; until: number } | null = null;
let gateInstalled = false;
/** Keys pressed while the picker was open, whose keyup has not come yet. */
const keysDown = new Set<string>();

/** Install the capture listeners once, at document start (index.ts). */
export function installPickerGate(): void {
  if (gateInstalled) return;
  gateInstalled = true;
  document.addEventListener('load', frameLoaded, true);
  for (const t of GATED) addEventListener(t, gate, { capture: true, passive: false });
}

/** Winnow's notice with a button is open: Esc closes it, and the page never hears that key (G9). */
let onEscape: (() => void) | null = null;
export function closeOnEscape(fn: (() => void) | null): void {
  onEscape = fn;
  if (fn) installPickerGate();
}

/** Run once the key that is down now has come up (at once when none is): its keyup must not
 *  land in a frame that gets the focus back (round 10, G9). */
let whenUp: (() => void) | null = null;
export function afterKeyUp(fn: () => void): void {
  if (!keysDown.size) return fn();
  whenUp = fn;
  setTimeout(keyIsUp, 1500);
}
function keyIsUp(): void {
  const fn = whenUp;
  whenUp = null;
  fn?.();
}

function gate(e: Event): void {
  const p = openPicker;
  if (p?.active) {
    p.handle(e);
    return;
  }
  if (FOCUS_OR_TEXT.test(e.type)) return;
  if (e.type === 'keydown' && e.isTrusted) {
    const key = (e as KeyboardEvent).key;
    if (keysDown.has(key) && (e as KeyboardEvent).repeat) return swallow(e); // still held down
    if (key === 'Escape' && onEscape) {
      // Outside the picker, a focused search field owns Escape (clear
      // the query or close suggestions). Leave the full key pair alone.
      const target = e.composedPath()[0];
      if (target instanceof Element && target.closest('input[type=search],[role=searchbox],[role=combobox]')) return;
      keysDown.add(key);
      swallow(e);
      onEscape();
      return;
    }
  }
  // The second click of a double-click that picked, and the browser's mouse events after a
  // tap that picked, land on whatever is now under the pointer: swallowed (F4, related).
  if ((e.type === 'keyup' || e.type === 'keypress') && keysDown.has((e as KeyboardEvent).key)) {
    // The rest of a key press that closed the picker (Esc, Enter): the page never hears it.
    if (e.type === 'keyup') keysDown.delete((e as KeyboardEvent).key);
    swallow(e);
    if (!keysDown.size) keyIsUp();
    return;
  }
  if (e.type === 'keydown') keysDown.clear();
  const lp = lastPick;
  if (!lp || e.type.startsWith('key') || e.type === 'wheel') return;
  if (performance.now() > lp.until) {
    lastPick = null;
    return;
  }
  const me = e as MouseEvent;
  if (typeof me.clientX !== 'number' || Math.abs(me.clientX - lp.x) > 12 || Math.abs(me.clientY - lp.y) > 12) return;
  if (e.target instanceof Element && inOwnUi(e.target)) return; // Winnow's notice works as normal
  e.stopImmediatePropagation();
  if (!e.type.startsWith('touch') && e.cancelable) e.preventDefault();
}

const FOCUS_OR_TEXT = /^(focus|blur|beforeinput|input|paste|cut|drop|composition)/;

function swallow(e: Event): void {
  e.stopImmediatePropagation();
  if (e.cancelable) e.preventDefault();
}

/** A field of the page that takes typed text. */
function takesText(el: Element | null): boolean {
  return el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

export class Picker {
  private host: HTMLElement | null = null;
  private root: ShadowRoot | null = null;
  private layer!: HTMLElement;
  private boxEl!: HTMLElement;
  private labelEl!: HTMLElement;
  private barEl: HTMLElement | null = null;
  private strips?: { top: number; bottom: number };
  private live!: HTMLElement;
  private buttons: HTMLElement[] = [];
  private readonly actions = new Map<HTMLElement, () => void>();
  private noteEl!: HTMLElement;
  private returnFocus: Element | null = null;
  private target: Element | null = null;
  private trail: Element[] = [];
  /** The pointer is over a component whose shadow root is closed. */
  private closed = false;
  /** Where the last click was. */
  private at: { x: number; y: number } | null = null;
  private popupCache = new WeakMap<Element, PopupUnit>();
  /** The target is a pop-up that goes as a whole, or a part of one. */
  private unit: PopupUnit | null = null;
  private part = false;
  /** The page can add its own controls after the outline was drawn. */
  private player = false;
  /** What is under the pointer itself (the target may be the pop-up around it). */
  private raw: Element | null = null;
  /** Pop-ups the user went inside of ("Smaller"): their parts are picked one by one. */
  private readonly opened = new WeakSet<Element>();
  /** Items outlined without their caption after "Smaller". */
  private readonly bare = new WeakSet<Element>();
  private workCache: { at: number; ok: boolean } | null = null;
  private readonly onPick: (el: Element, how: PickInfo) => void;
  private readonly onEnd: () => void;

  constructor(onPick: (el: Element, how: PickInfo) => void, onEnd: () => void) {
    this.onPick = onPick;
    this.onEnd = onEnd;
  }

  get active(): boolean {
    return !!this.host;
  }

  start(): void {
    if (this.host) return;
    this.host = createOwnHost();
    this.root = this.host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS_TEXT);
    this.root.adoptedStyleSheets = [sheet];
    this.layer = document.createElement('div');
    this.layer.className = 'layer';
    this.layer.setAttribute('popover', 'manual');
    this.boxEl = document.createElement('div');
    this.boxEl.className = 'box';
    this.labelEl = document.createElement('div');
    this.labelEl.className = 'label';
    const bar = document.createElement('div');
    bar.className = 'bar';
    this.barEl = bar;
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', 'Winnow: hide something');
    // Built from nodes, not innerHTML: pages with Trusted Types would reject markup strings.
    const text = document.createElement('span');
    text.className = 'text';
    const keys = document.createElement('span');
    keys.className = 'keys';
    const more = document.createElement('span');
    more.className = 'more';
    const kbd = (t: string) => Object.assign(document.createElement('kbd'), { textContent: t });
    more.append(' Or choose with ', kbd('←'), kbd('→'), ', ', kbd('Enter'), ' hides, ', kbd('Esc'), ' cancels.');
    const compact = document.createElement('span');
    compact.className = 'compact';
    compact.append(' or use ', kbd('←'), kbd('→'), ' then ', kbd('Enter'));
    keys.append('Click what to hide', compact, '.', more);
    const button = (t: string, onClick: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = t;
      this.actions.set(b, onClick);
      return b;
    };
    const bigger = button('Bigger', () => this.widen());
    bigger.title = 'Outline the block around this one (↑)';
    const smaller = button('Smaller', () => this.narrow());
    smaller.title = 'Back to the smaller block (↓)';
    const cancel = button('Cancel', () => this.stop());
    this.buttons = [bigger, smaller, cancel];
    // Why a pick was refused ("That is most of the page…"); it takes the instruction's place,
    // so the bar keeps its lines. Spoken by the live region too.
    this.noteEl = document.createElement('span');
    this.noteEl.className = 'note';
    text.append(this.noteEl, keys);
    const btns = document.createElement('span');
    btns.className = 'btns';
    btns.append(bigger, smaller, cancel);
    // Announces the outlined element to screen readers as the keyboard moves it.
    this.live = document.createElement('span');
    this.live.className = 'sr';
    this.live.setAttribute('role', 'status');
    bar.append(text, btns, this.live);
    this.layer.append(this.boxEl, this.labelEl, bar);
    this.root.append(this.layer);
    // A site's modal dialog makes everything outside it inert, Winnow's layer included: live
    // inside the topmost open modal then, otherwise at the end of <html>. The layer is a popover,
    // so it is drawn in the top layer at the window's edges even inside a transformed dialog (N11).
    this.returnFocus = deepActive();
    // Inside an open popover of the page, so that a click on the layer counts as a click inside
    // it and the browser does not close it (light dismiss) before the pick (round 9, F13).
    (openModal() ?? openPopover() ?? document.documentElement).append(this.host);
    try {
      this.layer.showPopover();
    } catch {
      /* no popover support: the fixed layer with the top z-index still covers the page */
    }
    // Every event goes to handle() from the capture listeners on window (installPickerGate).
    installPickerGate();
    openPicker = this;
    addEventListener('scroll', this.redraw, { capture: true, passive: true });
    addEventListener('resize', this.redraw, { passive: true });
    // The keys must reach this document wherever focus was when the picker started (round 7, Dia:
    // started from the popup, focus stayed elsewhere and only the Cancel button worked): take
    // focus onto the bar, and take it back whenever the window regains focus.
    bar.tabIndex = -1;
    this.takeFocus();
    // Start on the block in the middle of the screen, so Enter or Tab work straight away.
    this.raw = this.startBlock();
    if (this.raw) this.set(this.aim(this.raw));
    this.draw();
  }

  stop(): void {
    if (!this.host) return;
    if (openPicker === this) openPicker = null;
    removeEventListener('scroll', this.redraw, true);
    removeEventListener('resize', this.redraw);
    try {
      this.layer.hidePopover();
    } catch {
      /* not shown as a popover */
    }
    this.host.remove();
    this.buttons = [];
    this.host = this.root = null;
    this.target = this.raw = null;
    this.unit = null;
    this.trail = [];
    // Focus goes back to where it was before the picker opened (M5). After a keyboard pick the
    // notice's Undo button takes it (index.ts); after a mouse pick it stays here (N3).
    const back = this.returnFocus;
    this.returnFocus = null;
    const give = () => {
      try {
        if (back instanceof HTMLElement && back.isConnected && back !== document.body) back.focus({ preventScroll: true });
        else (document.activeElement as HTMLElement | null)?.blur?.();
      } catch {
        /* best effort */
      }
    };
    // Back to a frame only when the key that closed the picker is up: the frame would hear it.
    if (back instanceof HTMLIFrameElement) {
      (document.activeElement as HTMLElement | null)?.blur?.();
      afterKeyUp(give);
    } else give();
    this.onEnd();
  }

  private takeFocus(): void {
    if (this.taking) return;
    this.taking = true;
    try {
      window.focus();
      // Focus inside another frame (an embed, an ad) would keep the keys from this document.
      const a = document.activeElement;
      if (a instanceof HTMLIFrameElement || a instanceof HTMLFrameElement || a instanceof HTMLElement) a.blur();
      this.barEl?.focus({ preventScroll: true });
    } catch {
      /* focus is best effort */
    } finally {
      this.taking = false;
    }
  }

  /** Focus moved while the picker is open: into the page or a frame of it, or back to the window. */
  private refocus(e: Event): void {
    if (e.type === 'focusout') return;
    if (e.type === 'blur') {
      // The window itself lost focus: to another window, or to a frame of this page.
      if (e.target === window) setTimeout(() => {
        if (this.host && document.activeElement instanceof HTMLIFrameElement) this.takeFocus();
      }, 0);
      return;
    }
    if (this.host && !(e.target instanceof Element && inOwnUi(e.target))) this.takeFocus();
  }
  private taking = false;

  /**
   * Every pointer, mouse, touch, click, key and wheel event while the picker is open, from the
   * capture listeners on window: it goes no further, to the page or to anything else (F4).
   * The bar's buttons are pressed from here too, by where the click is.
   */
  handle(e: Event): void {
    if (!this.host) return;
    const t = e.type;
    e.stopImmediatePropagation();
    if (FOCUS_OR_TEXT.test(t)) {
      if (t.startsWith('focus') || t === 'blur') this.refocus(e);
      else if (e.cancelable) e.preventDefault();
      return;
    }
    if (t === 'keydown') {
      // A site that took the focus back into a field of its own: the letter does not land there.
      const k = e as KeyboardEvent;
      if (takesText(deepActive()) && !k.metaKey && !k.ctrlKey) {
        e.preventDefault();
        this.takeFocus();
      }
      // Its keyup (and keypress) are swallowed too, also after the picker closes on this key.
      keysDown.add((e as KeyboardEvent).key);
      this.key(e as KeyboardEvent);
      return;
    }
    if (t === 'keyup') keysDown.delete((e as KeyboardEvent).key);
    if (t === 'keypress' || t === 'keyup') {
      // Keys the picker uses do nothing else; other keys (Page Down, Space) still scroll.
      if (PICKER_KEYS.has((e as KeyboardEvent).key)) e.preventDefault();
      return;
    }
    if (t === 'wheel') {
      this.wheel(e as WheelEvent);
      return;
    }
    const me = e as MouseEvent;
    const touch = t.startsWith('touch') || (e as PointerEvent).pointerType === 'touch' || (e as PointerEvent).pointerType === 'pen';
    // A touch is left to make its tap (a click, which picks) and to scroll the page (F15).
    if (!touch && e.cancelable && t !== 'pointermove' && t !== 'mousemove') e.preventDefault();
    if (t.startsWith('touch') || typeof me.clientX !== 'number') return;
    const onBar = this.onBar(me.clientX, me.clientY);
    if (t === 'pointermove') {
      if (!onBar) this.move(me.clientX, me.clientY);
    } else if (t === 'click') {
      if (onBar) this.pressAt(me.clientX, me.clientY);
      else this.clickAt(me.clientX, me.clientY);
    }
  }

  /** The point is on the instruction bar (which takes its own clicks). */
  private onBar(x: number, y: number): boolean {
    return !!this.barEl && inside(this.barEl, x, y);
  }

  /** A click on the bar: press the button under it. */
  private pressAt(x: number, y: number): void {
    const b = this.buttons.find((el) => inside(el, x, y));
    if (b) this.actions.get(b)?.();
  }

  /**
   * The wheel and trackpad scroll the page (H2): the scrollable box under the pointer, else the
   * page itself, unless the page switched its own scrolling off. Never a click.
   */
  private wheel(e: WheelEvent): void {
    if (e.ctrlKey) return; // pinch to zoom: the browser's own
    e.preventDefault();
    const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? innerHeight : 1;
    let dx = e.deltaX * k;
    let dy = e.deltaY * k;
    if (e.shiftKey && !dx) [dx, dy] = [dy, 0];
    const start = this.pageAt(e.clientX, e.clientY)[0] ?? null;
    for (let el: Element | null = start; el && el !== document.body && el !== document.documentElement; el = el.parentElement ?? ((el.getRootNode() as ShadowRoot).host ?? null)) {
      if (canScroll(el, dx, dy)) {
        el.scrollBy({ left: dx, top: dy, behavior: 'instant' as ScrollBehavior });
        this.draw();
        return;
      }
    }
    if (!pageScrollLocked()) scrollBy({ left: dx, top: dy, behavior: 'instant' as ScrollBehavior });
    this.draw();
  }

  private move(x: number, y: number): void {
    const el = this.elementAt(x, y);
    this.raw = el;
    if (!el) {
      // Over the page background, or a gap between items: nothing is outlined, so a click there
      // does nothing. A block widened to on purpose stays outlined while the pointer is in it.
      if (this.target && !(this.trail.length && inside(this.target, x, y))) {
        this.set(null);
        this.draw();
      }
      return;
    }
    if (this.trail.includes(el)) return;
    const a = this.aim(el);
    if (a.el !== this.target || !!a.unit !== !!this.unit) {
      if (this.trail.includes(a.el)) return;
      this.set(a);
      this.draw();
    }
  }

  private set(a: Aim | null): void {
    this.target = a?.el ?? null;
    this.player = !!a && !a.unit && !a.part && isPlayerShell(a.el);
    this.unit = a?.unit ?? null;
    this.part = a?.part ?? false;
    this.trail = [];
  }

  /**
   * What a pick on this element takes (G2). In a site's pop-up: the whole pop-up, unless the
   * user went inside it ("Smaller") or it holds content of the site's own (a picture viewer, an
   * account panel), where its parts come first. Elsewhere the element, with its caption.
   */
  private aim(el: Element, keyboardScope: Element | null = null): Aim {
    const u = this.unitOf(el);
    if (!u.popup) return { el: this.bare.has(el) ? el : withCaption(el), unit: null, part: false };
    const inBox = el !== u.box && composedContains(u.box, el) && !isAllOf(el, u.box);
    if (!inBox || !(keyboardScope === u.box || this.opened.has(u.box) || holdsSiteContent(u.box))) return { el: u.box, unit: u, part: false };
    const c = this.bare.has(el) ? el : withCaption(el);
    return { el: composedContains(u.box, c) && !isAllOf(c, u.box) ? c : el, unit: null, part: true };
  }

  /**
   * Page elements at a point, topmost first: Winnow's own layers, <html> and <body> aside. Open
   * shadow roots are entered, at any depth (round 9, F11): the topmost element is the one
   * inside the component, not the component's host. A closed shadow root cannot be entered:
   * `this.closed` records that the pointer is over one, and the bar says so.
   */
  private pageAt(x: number, y: number): Element[] {
    const list = document.elementsFromPoint(x, y).filter((el) => !inOwnUi(el) && el !== document.documentElement && el !== document.body);
    this.closed = false;
    let top = list[0];
    for (let depth = 0; top && depth < 30; depth++) {
      const root = top.shadowRoot;
      if (!root) {
        this.closed = closedRoot(top);
        break;
      }
      const inner = root.elementsFromPoint(x, y).filter((el) => el.getRootNode() === root && !inOwnUi(el));
      if (!inner.length) break;
      list.unshift(...inner);
      top = inner[0];
    }
    return list;
  }

  /**
   * What a pick at this point would take: the topmost element under the pointer. A frame is one
   * block (the pointer never reaches inside it). The page background, a blank margin and a gap
   * between the items of a list or grid are nothing (H1, N6); a pop-up's backdrop is its pop-up.
   */
  private elementAt(x: number, y: number): Element | null {
    const el = this.pageAt(x, y)[0];
    if (!el) return null;
    if (this.pageSized(el)) return this.isPopup(el) ? el : null;
    if (gapAt(el, x, y)) return null;
    return el;
  }

  private unitOf(el: Element): PopupUnit {
    let u = this.popupCache.get(el);
    if (!u) {
      u = popupUnitFor(el, () => !this.pageWorks());
      this.popupCache.set(el, u);
    }
    return u;
  }

  /** Whether the page works as it is now, asked at most once a second. */
  private pageWorks(): boolean {
    const now = performance.now();
    if (!this.workCache || now - this.workCache.at > 1000) this.workCache = { at: now, ok: checkPage({ scroll: false }).ok };
    return this.workCache.ok;
  }

  private isPopup(el: Element): boolean {
    return this.unitOf(el).popup;
  }

  /** An element as big as the page itself: most of the viewport's width and height. */
  private pageSized(el: Element): boolean {
    const r = el.getBoundingClientRect();
    const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
    const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return w >= innerWidth * 0.9 && h >= innerHeight * 0.85;
  }

  /** A click: act on what is under the pointer at that moment, not on the last hover. */
  private clickAt(x: number, y: number): void {
    this.at = { x, y };
    const hit = this.elementAt(x, y);
    if (!hit) {
      // A block widened to on purpose (Bigger, ↑) is picked by a click anywhere inside it, a gap
      // between its items included. Otherwise: the page background, do nothing, stay open.
      if (this.target && this.trail.length && inside(this.target, x, y)) this.pick(false);
      return;
    }
    this.raw = hit;
    if (!this.target || !composedContains(this.target, hit)) this.set(this.aim(hit));
    this.pick(false);
  }

  private pick(keyboard: boolean): void {
    const el = this.target;
    if (!el) return;
    if (this.player && !isPlayerShell(el)) {
      this.set(null);
      this.draw();
      this.say('The player changed. Pick again.');
      return;
    }
    // Most of the screen or of the page is not something Winnow should hide (H1): refuse, say
    // why, stay open. No override. A pop-up is judged as a whole by the caller instead (N1).
    if (!this.unit && !this.part && tooBig(el)) {
      this.say('That is most of the page. Pick something smaller.');
      return;
    }
    const what = this.unit ? { unit: this.unit } : this.part ? { part: true } : {};
    const returnFocus = this.returnFocus instanceof HTMLElement && this.returnFocus !== document.body ? this.returnFocus : null;
    if (!keyboard && this.at) lastPick = { ...this.at, until: performance.now() + 800 };
    this.stop();
    this.onPick(el, { keyboard, returnFocus, ...what });
  }

  private say(text: string): void {
    this.noteEl.textContent = text;
    this.live.textContent = text;
  }

  private widen(): void {
    const t = this.target;
    const p = t && !this.unit ? parentOf(t) : null; // a whole pop-up is as big as it gets
    if (!t || !p || p === document.body || p === document.documentElement) return;
    const u = this.unitOf(p);
    const whole = u.popup && (p === u.box || !composedContains(u.box, p) || isAllOf(p, u.box));
    this.trail.push(t);
    this.target = whole ? u.box : u.popup || this.bare.has(p) ? p : withCaption(p);
    this.player = !u.popup && isPlayerShell(this.target);
    this.unit = whole ? u : null;
    this.part = u.popup && !whole;
    this.draw();
  }

  private narrow(): void {
    const u = this.unit;
    if (u) this.opened.add(u.box);
    let c: Element | null = this.trail.pop() ?? null;
    if (!c && u) c = this.partOf(u.box);
    // Arrow navigation can stop on the player itself without hovering its media.
    else if (!c && this.player && this.target) c = this.target.querySelector(':scope > :is(iframe,video)');
    else if (!c && this.raw && this.target && this.raw !== this.target && composedContains(this.target, this.raw)) c = this.raw;
    if (!c) {
      if (u) this.say('There is nothing smaller to pick in this pop-up.');
      return;
    }
    this.bare.add(c);
    this.target = c;
    this.player = isPlayerShell(c);
    this.unit = null;
    const cu = this.unitOf(c);
    this.part = cu.popup && composedContains(cu.box, c);
    this.draw();
  }

  /** The part of a pop-up "Smaller" goes to: the one under the pointer, else its largest. */
  private partOf(box: Element): Element | null {
    if (this.raw && this.raw !== box && composedContains(box, this.raw) && !isAllOf(this.raw, box)) return this.raw;
    let at = box;
    for (let i = 0; i < 12; i++) {
      const kids = [...(at.shadowRoot?.children ?? []), ...at.children].filter((k) => {
        const r = k.getBoundingClientRect();
        return r.width >= 16 && r.height >= 10 && getComputedStyle(k).visibility === 'visible' && !inOwnUi(k);
      });
      const all = kids.find((k) => isAllOf(k, box));
      if (!all) {
        const area = (k: Element) => k.getBoundingClientRect().width * k.getBoundingClientRect().height;
        return kids.sort((a, b) => area(b) - area(a))[0] ?? null;
      }
      at = all;
    }
    return null;
  }

  private key(e: KeyboardEvent): void {
    // Our shadow root is closed, so the event's path seen from the window stops at the host: ask
    // the root which of our buttons has focus.
    const focused = this.root?.activeElement ?? null;
    const onButton = this.buttons.find((b) => b === focused);
    // Enter/Space on one of the bar's buttons press it (the bar itself holding focus does not count).
    if (onButton && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      this.actions.get(onButton)?.();
      return;
    }
    if (e.key === 'Tab') {
      // Tab moves between the bar's buttons, round and round (M5); it never leaves for the page.
      const i = onButton ? this.buttons.indexOf(onButton) : -1;
      const n = this.buttons.length;
      const next = i < 0 ? (e.shiftKey ? n - 1 : 0) : (i + (e.shiftKey ? n - 1 : 1)) % n;
      this.buttons[next]?.focus();
    } else if (e.key === 'Escape') this.stop();
    else if (e.key === 'ArrowUp') this.widen();
    else if (e.key === 'ArrowDown') this.narrow();
    else if (e.key === 'Enter' && this.target) this.pick(true);
    else if (e.key === 'ArrowRight') this.step(1);
    else if (e.key === 'ArrowLeft') this.step(-1);
    else return;
    e.preventDefault();
  }

  private readonly redraw = () => {
    this.strips = undefined;
    this.draw();
  };

  /** The opening target can be a tall article. Docking at the other
   * end must not block the first pick on a fixed header or footer.
   * Two point samples on opening and scroll, never a page walk. */
  private stripInset(top: boolean): number {
    const y = Math.min(26, innerHeight / 2);
    const hits = document.elementsFromPoint(innerWidth / 2, top ? y : innerHeight - y);
    for (const el of hits.slice(0, 16)) {
      if (el === document.body || el === document.documentElement || inOwnUi(el)) continue;
      if (!['fixed', 'sticky'].includes(getComputedStyle(el).position)) continue;
      const r = el.getBoundingClientRect();
      const depth = top ? r.bottom : innerHeight - r.top;
      if (depth > 0 && depth < Math.min(innerHeight / 3, 180)) return depth;
    }
    return 0;
  }

  /** A block the keyboard can move to: a visible element of a useful size. */
  private isBlock(el: Element): boolean {
    if (inOwnUi(el) || el === document.body || el === document.documentElement) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 80 || r.height < 24) return false;
    // Short lines such as a byline between the introduction and a large picture deserve
    // their own stop. Keep empty spacers and narrow badges out of the arrow-key sequence.
    if (r.height < 40 && (r.width < 160 || !el.textContent?.trim())) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'inline' || cs.display === 'contents' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    // A wrapper exactly the size of its only child adds nothing: the child stands for it.
    const only = el.childElementCount === 1 ? el.firstElementChild!.getBoundingClientRect() : null;
    return !(only && Math.abs(only.width - r.width) < 2 && Math.abs(only.height - r.height) < 2);
  }

  /** Blocks in document order (bounded, so huge pages stay quick). */
  private blocks(root: Element = document.body): Element[] {
    const out: Element[] = [];
    if (!root) return out;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let seen = 0;
    for (let n = walker.nextNode(); n && seen < 6000; n = walker.nextNode(), seen++) {
      const el = n as Element;
      if (inOwnUi(el) || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|svg)$/i.test(el.tagName)) continue;
      if (this.isBlock(el)) out.push(el);
    }
    return out;
  }

  private startBlock(): Element | null {
    for (let el = this.elementAt(innerWidth / 2, innerHeight / 2); el; el = parentOf(el)) if (this.isBlock(el)) return el;
    return this.blocks().find((b) => {
      const r = b.getBoundingClientRect();
      return r.bottom > 0 && r.top < innerHeight;
    }) ?? null;
  }

  /** A floating panel can still leave the page usable. Only stay inside
   * when a modal or its backdrop separates the panel from the page. */
  private keyboardScope(): Element | null {
    const u = this.unit ?? (this.part && this.target ? this.unitOf(this.target) : null);
    // The unit is cached, but the site can dismiss it while the picker is open.
    if (u?.popup && u.box.isConnected && shown(u.box) && (
      u.dialogs.some(d => d.open) || u.extra.some(shown) || u.box.matches('[aria-modal="true" i]') ||
      (u.main !== u.box && this.pageSized(u.main))
    )) return u.box;
    return openModal();
  }

  /** Move to the next (+1) or previous (-1) block in document order. */
  private step(dir: 1 | -1): void {
    const scope = this.keyboardScope();
    const all = this.blocks(scope ?? document.body);
    if (!all.length) return;
    const cur = this.target;
    // A modal's children are keyboard stops even when a pointer pick would
    // take the whole dialog. Leave pointer selection and Smaller unchanged.
    const side = dir > 0 ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING;
    const order = dir > 0 ? all : [...all].reverse();
    const ahead = cur ? order.filter((b) => b !== cur && !!(cur.compareDocumentPosition(b) & side)) : order;
    let next: Aim | undefined;
    for (const b of [...ahead, ...order]) {
      const a = this.aim(b, scope);
      if (scope && !composedContains(scope, a.el)) continue;
      // Leaving a non-modal panel, skip page wrappers Enter would refuse.
      if (!scope && (this.unit || this.part) && !a.unit && !a.part && tooBig(a.el)) continue;
      // Only Bigger should widen a selected part to its wrapper, even on wraparound.
      if (cur && composedContains(a.el, cur)) continue;
      next = a;
      this.raw = b;
      break;
    }
    if (!next) return;
    this.set(next);
    next.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.draw();
  }

  private draw(): void {
    if (!this.root) return;
    const t = this.target;
    if (!t || !t.isConnected) {
      this.boxEl.style.display = this.labelEl.style.display = 'none';
      if (this.closed && !this.noteEl.textContent) this.noteEl.textContent = CLOSED_NOTE;
      // Nothing outlined: say so, rather than keep the last element's name (N18).
      this.labelEl.textContent = '';
      this.live.textContent = this.noteEl.textContent || 'Nothing outlined';
      return;
    }
    const r = t.getBoundingClientRect();
    Object.assign(this.boxEl.style, { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const kind = this.player ? 'Floating player' : kindOf(t);
    this.labelEl.textContent = `${this.unit ? (hasBackground(this.unit) ? 'Pop-up with its background' : 'Pop-up') : this.part ? `${kind} in this pop-up` : kind} · ${Math.round(r.width)} × ${Math.round(r.height)}`;
    this.noteEl.textContent = this.closed ? CLOSED_NOTE : '';
    const heading = t.querySelector<HTMLElement>('h1,h2,h3,h4,h5,h6,[role=heading]');
    const name = t.getAttribute('aria-label')?.trim() || (heading?.offsetHeight && heading.innerText) ||
      (t instanceof HTMLElement ? t.innerText : t.textContent);
    const words = (name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    this.live.textContent = `Outlined: ${this.labelEl.textContent}${words ? ` · “${words}”` : ''}`;
    this.labelEl.style.display = 'block';
    const bar = this.barEl?.getBoundingClientRect();
    const label = this.labelEl.getBoundingClientRect();
    this.labelEl.style.left = `${Math.max(0, Math.min(r.left, innerWidth - label.width))}px`;
    this.labelEl.style.top = `${Math.max(0, Math.min(r.top, innerHeight) - label.height - 1)}px`;
    // Keep the instruction bar off the block it describes: at the bottom by default, at the top
    // only while the block actually reaches under the bar there and leaves room at the top.
    if (this.barEl && bar) {
      const barH = bar.height || 44;
      const atTop = this.barEl.classList.contains('top');
      const strips = this.strips ??= { top: this.stripInset(true), bottom: this.stripInset(false) };
      const bottomEdge = innerHeight - 16 - strips.bottom;
      const bottomBand = { top: bottomEdge - barH, bottom: bottomEdge };
      const overlapsBottom = r.bottom > bottomBand.top && r.top < bottomBand.bottom && r.right > bar.left && r.left < bar.right;
      const roomAtTop = r.top > barH + 24 + strips.top;
      const useTop = roomAtTop && (atTop ? r.bottom > bottomBand.top - 8 : overlapsBottom);
      this.barEl.classList.toggle('top', useTop);
      this.barEl.style.marginTop = useTop ? strips.top + 'px' : '';
      this.barEl.style.marginBottom = useTop ? '' : strips.bottom + 'px';
    }
  }
}

/** The parent element, or the host of the shadow root the element sits in. */
export function parentOf(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

/** A custom element whose shadow root is closed to the page (and to the picker). */
function closedRoot(el: Element): boolean {
  if (!el.localName.includes('-') || el.shadowRoot) return false;
  try {
    const dom = (globalThis as unknown as { chrome?: { dom?: { openOrClosedShadowRoot?: (e: Element) => ShadowRoot | null } } }).chrome?.dom;
    return !!dom?.openOrClosedShadowRoot?.(el);
  } catch {
    return false;
  }
}

/** The point is inside the element's box. */
function inside(el: Element, x: number, y: number): boolean {
  const r = el.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/** A box that can scroll further in the direction of the wheel. */
function canScroll(el: Element, dx: number, dy: number): boolean {
  const cs = getComputedStyle(el);
  const sy = /(auto|scroll|overlay)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
  const sx = /(auto|scroll|overlay)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
  if (dy && sy && (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0)) return true;
  if (dx && sx && (dx > 0 ? el.scrollLeft + el.clientWidth < el.scrollWidth - 1 : el.scrollLeft > 0)) return true;
  return false;
}

function pageScrollLocked(): boolean {
  const o = (e: Element | null) => (e ? getComputedStyle(e).overflowY : '');
  return ['hidden', 'clip'].includes(o(document.documentElement)) || ['hidden', 'clip'].includes(o(document.body));
}

/**
 * The point falls in a gap of a list or grid (N6): `el` is the topmost element there, the point
 * is in none of its children, the child nearest the point has at least two look-alike siblings
 * (same tag, about the same size, items rather than lines of text), and the point lies between
 * two of them, across or down. Such a container is background, like a margin. Padding inside a
 * card (not between two items) is not a gap: a click there picks the card.
 */
export function gapAt(el: Element, x: number, y: number): boolean {
  const kids: { e: Element; r: DOMRect }[] = [];
  for (const c of el.children) {
    if (inOwnUi(c) || /^(SCRIPT|STYLE|TEMPLATE|LINK|META)$/.test(c.tagName)) continue;
    const r = c.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return false;
    kids.push({ e: c, r });
    if (kids.length > 400) break;
  }
  if (kids.length < 3) return false;
  const dist = (r: DOMRect) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
  let near = kids[0]!;
  for (const k of kids) if (dist(k.r) < dist(near.r)) near = k;
  if (Math.min(near.r.width, near.r.height) < 32) return false;
  const alike = kids.filter((k) => k.e.tagName === near.e.tagName && Math.abs(k.r.width - near.r.width) <= near.r.width * 0.3 && Math.abs(k.r.height - near.r.height) <= near.r.height * 0.5);
  if (alike.length < 3) return false;
  // Between two of them: side by side with the point in the gutter, or one above the other.
  for (const a of alike) {
    for (const b of alike) {
      if (a === b) continue;
      const rowOverlap = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (a.r.right <= x && x <= b.r.left && rowOverlap > 0 && y >= Math.max(a.r.top, b.r.top) - 1 && y <= Math.min(a.r.bottom, b.r.bottom) + 1) return true;
      const colOverlap = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      if (a.r.bottom <= y && y <= b.r.top && colOverlap > 0 && x >= Math.max(a.r.left, b.r.left) - 1 && x <= Math.min(a.r.right, b.r.right) + 1) return true;
    }
  }
  return false;
}

/** The element with keyboard focus, looking inside open shadow roots. */
function deepActive(): Element | null {
  let a: Element | null = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  return a;
}

/** The topmost open popover of the page, if any (not Winnow's own). */
function openPopover(): HTMLElement | null {
  let found: HTMLElement | null = null;
  try {
    for (const d of document.querySelectorAll('[popover]')) if (d.matches(':popover-open') && !inOwnUi(d) && !(d instanceof HTMLDialogElement)) found = d as HTMLElement;
  } catch {
    /* :popover-open unsupported */
  }
  return found;
}

/** The topmost open modal <dialog> of the page, if any. */
export function openModal(): HTMLDialogElement | null {
  let found: HTMLDialogElement | null = null;
  try {
    for (const d of document.querySelectorAll('dialog[open]')) if (d.matches(':modal')) found = d as HTMLDialogElement;
  } catch {
    /* :modal unsupported */
  }
  return found;
}

/**
 * Too big to hide by hand: more than half the window's area, or more than half the page's
 * height at more than half the window's width (a page wrapper, the main column).
 */
export function tooBig(el: Element): boolean {
  const r = el.getBoundingClientRect();
  const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
  const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
  if (w * h > innerWidth * innerHeight * 0.5) return true;
  const pageH = Math.max(document.documentElement.scrollHeight, innerHeight);
  return r.height > pageH * 0.5 && r.width > innerWidth * 0.5 && pageH > innerHeight * 1.2;
}

/** A plain name for what is outlined ("Picture", "Link", "Section"). */
function kindOf(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (tag === 'img' || tag === 'picture' || tag === 'svg') return 'Picture';
  if (tag === 'figure') return 'Figure';
  if (tag === 'iframe') return 'Embedded frame';
  if (tag === 'video') return 'Video';
  if (tag === 'a') return 'Link';
  if (tag === 'dialog' || el.getAttribute('role') === 'dialog') return 'Dialog';
  if (/^h[1-6]$/.test(tag)) return 'Heading';
  if (tag === 'li' || tag === 'article') return 'Item';
  if (tag === 'button') return 'Button';
  // A badge or a word is no section (F22).
  const b = box(el);
  if (b.w < 120 && b.h < 40) return el.textContent?.trim() ? 'Text' : 'Small item';
  return 'Section';
}
