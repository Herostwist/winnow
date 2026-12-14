/**
 * Page overlay for "Show hidden items" and highlight-only mode.
 *
 * A single fixed, pointer-transparent host in a shadow root draws boxes
 * over regions; page elements are never restyled for this. Styles use a
 * constructable stylesheet so strict page CSPs don't block them.
 */
import { createOwnHost } from './dom.ts';

export interface Mark {
  el: Element;
  tone: 'ad' | 'unsure' | 'revealed';
  text: string;
  /** The first words of the item, so every chip has its own accessible name. */
  name?: string;
  /** A linked picture's own description, alongside the slot's existing ordinal. */
  picture?: string;
  actions?: { label: string; onClick: (keyboard: boolean) => void; primary?: boolean }[];
  /** The item's own caption ("ADVERTISEMENT" above it): its chip does not cover it (L1). */
  avoid?: Element | null;
}

const CSS = `
:host { all: initial; }
.layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; contain: layout style; }
.box { position: absolute; left: 0; top: 0; box-sizing: border-box; border-radius: 6px; pointer-events: none; }
.box.ad { outline: 2px solid rgba(214, 64, 52, 0.95); outline-offset: -1px; background: rgba(214, 64, 52, 0.08); }
.box.unsure { outline: 2px dashed rgba(196, 140, 20, 0.95); outline-offset: -1px; background: rgba(196, 140, 20, 0.06); }
.box.revealed { outline: 2px dashed rgba(72, 96, 88, 0.85); outline-offset: -1px; }
.tag { position: absolute; top: 4px; left: 0; box-sizing: border-box; display: flex; gap: 4px; align-items: center; max-width: calc(100% - 8px);
  font: 600 11px/1.2 system-ui, -apple-system, "Segoe UI", sans-serif; color: #fff; pointer-events: auto;
  background: rgba(24, 30, 28, 0.88); border-radius: 6px; padding: 3px 4px 3px 7px; box-shadow: 0 1px 4px rgba(0,0,0,.25); }
.box.ad .tag { background: rgba(170, 40, 30, 0.94); }
.box.unsure .tag { background: rgba(140, 96, 6, 0.94); }
.tag span { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding-right: 3px; }
/* Wrap the description first, and keep each button as wide as its own label. */
.box.narrow .tag { flex-wrap: wrap; }
.box.narrow .tag span { white-space: normal; flex: 1 0 100%; overflow-wrap: anywhere; }
button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; flex: none; min-height: 24px; min-width: 24px;
  font: 600 12px/1 system-ui, -apple-system, sans-serif; padding: 5px 9px; border-radius: 4px; cursor: pointer;
  background: rgba(255,255,255,0.16); color: #fff; white-space: nowrap; }
button:hover { background: rgba(255,255,255,0.28); }
button:focus-visible { outline: 2px solid #9fe0c4; outline-offset: 1px; }
button.primary { background: #fff; color: #18201d; }
button.primary:hover { background: #e7f2ed; }
@media (forced-colors: active) {
  .tag { background: Canvas; color: CanvasText; outline: 1px solid CanvasText; }
  button { background: ButtonFace; color: ButtonText; border: 1px solid ButtonText; }
  button:focus-visible { outline-color: Highlight; }
}
@media (prefers-reduced-motion: no-preference) { .box { transition: opacity .12s ease; } }
/* Printing a page with "Show hidden items" on prints the page, not Winnow's marks (N15). */
@media print { .layer { display: none !important; } }
`;

/** Boxes narrower than this wrap their tag (label above the buttons). */
const NARROW_PX = 300;

const PAGE_DIALOG = 'dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]';

export class Overlay {
  private host: HTMLElement | null = null;
  private layer: HTMLElement | null = null;
  private marks = new Map<Element, { mark: Mark; node: HTMLElement }>();
  private raf = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly onScroll = () => this.schedule();

  set(marks: Mark[]): void {
    const keep = new Set(marks.map((m) => m.el));
    for (const [el, { node }] of this.marks) {
      if (!keep.has(el)) {
        node.remove();
        this.marks.delete(el);
      }
    }
    if (!marks.length) {
      this.destroy();
      return;
    }
    this.ensure();
    for (const m of marks) {
      const prev = this.marks.get(m.el);
      if (prev && prev.mark.text === m.text && prev.mark.tone === m.tone && (prev.mark.actions?.length ?? 0) === (m.actions?.length ?? 0)) {
        if (prev.mark.name !== m.name || prev.mark.picture !== m.picture) this.nameTag(prev.node.firstElementChild!, m);
        prev.mark = m;
        continue;
      }
      prev?.node.remove();
      const node = this.render(m);
      this.layer!.append(node);
      this.marks.set(m.el, { mark: m, node });
    }
    this.schedule();
  }

  /** Refresh "1 of 2" in place so an adjacent correction keeps keyboard focus. */
  private nameTag(tag: Element, m: Mark): void {
    const name = [m.picture, m.name].filter(Boolean).join(', ');
    tag.firstElementChild!.textContent = m.picture || m.text;
    if (m.picture) tag.setAttribute('title', m.text);
    else tag.removeAttribute('title');
    tag.setAttribute('aria-label', name ? `Winnow: ${m.text} — “${name}”` : `Winnow: ${m.text}`);
    for (const button of tag.querySelectorAll('button')) {
      if (name) button.setAttribute('aria-label', `${button.textContent}: “${name}”`);
      else button.removeAttribute('aria-label');
    }
  }

  private render(m: Mark): HTMLElement {
    const node = document.createElement('div');
    node.className = `box ${m.tone}`;
    const tag = document.createElement('div');
    tag.className = 'tag';
    tag.setAttribute('role', 'group');
    tag.append(document.createElement('span'));
    for (const [i, a] of (m.actions ?? []).entries()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = a.label;
      if (a.primary) btn.className = 'primary';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        // A click from Enter or Space has no pointer position (detail 0): the keyboard's.
        this.marks.get(m.el)?.mark.actions?.[i]?.onClick(e.detail === 0);
      });
      tag.append(btn);
    }
    this.nameTag(tag, m);
    node.append(tag);
    return node;
  }

  private ensure(): void {
    if (this.host?.isConnected) return;
    this.host = createOwnHost();
    const shadow = this.host.attachShadow({ mode: 'open' });
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      shadow.adoptedStyleSheets = [sheet];
    } catch {
      const style = document.createElement('style');
      style.textContent = CSS;
      shadow.append(style);
    }
    this.layer = document.createElement('div');
    this.layer.className = 'layer';
    shadow.append(this.layer);
    document.documentElement.append(this.host);
    addEventListener('scroll', this.onScroll, { capture: true, passive: true });
    addEventListener('resize', this.onScroll, { passive: true });
    this.timer = setInterval(() => this.schedule(), 700);
  }

  private schedule(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.position();
    });
  }

  private position(): void {
    const vh = innerHeight;
    // Tags of nested or touching boxes would sit on top of each other at the same corner.
    // Place them in reading order and push a tag down past any tag it would overlap.
    const visible: { node: HTMLElement; r: DOMRect; el: Element; picture: boolean }[] = [];
    for (const [el, { node, mark }] of this.marks) {
      if (!el.isConnected) {
        node.style.display = 'none';
        continue;
      }
      const r = el.getBoundingClientRect();
      // An item the page covers (its own dialog over a dimmed backdrop, a full-screen layer)
      // gets no chip: the chip would float over the page's dialog.
      if (r.width < 1 || r.height < 1 || r.bottom < -50 || r.top > vh + 50 || this.covered(el, r)) {
        node.style.display = 'none';
        continue;
      }
      node.style.display = '';
      node.style.transform = `translate(${Math.round(r.left)}px, ${Math.round(r.top)}px)`;
      node.style.width = `${Math.round(r.width)}px`;
      node.style.height = `${Math.round(r.height)}px`;
      const width = Math.min(innerWidth - 8, r.width);
      const picture = !!mark.picture && width >= 210;
      node.classList.toggle('narrow', !picture && width < NARROW_PX);
      visible.push({ node, r, el, picture });
    }
    visible.sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left);
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const vw = document.documentElement.clientWidth || innerWidth;
    const clampX = (x: number, w: number) => Math.max(4, Math.min(x, vw - w - 4));
    const clash = (x: number, y: number, w: number, h: number) => placed.some((p) => x < p.x + p.w && p.x < x + w && y < p.y + p.h + 2 && p.y < y + h + 2);
    const pushDown = (x: number, y: number, w: number, h: number) => {
      for (let moved = true, guard = 0; moved && guard < 12; guard++) {
        moved = false;
        for (const p of placed) {
          if (x < p.x + p.w && p.x < x + w && y < p.y + p.h + 2 && p.y < y + h + 2) {
            y = p.y + p.h + 4;
            moved = true;
          }
        }
      }
      return y;
    };
    const headings: DOMRect[] = [];
    // The page's headings, and its own navigation and dialogs (reviewer, L1): chips go elsewhere.
    for (const e of document.querySelectorAll('h1, h2, h3, h4, [role=heading], nav, [role=navigation], dialog[open], [role=dialog], [aria-modal=true]')) {
      if (headings.length >= 200) break;
      const hr = e.getBoundingClientRect();
      if (hr.width > 0 && hr.bottom > 0 && hr.top < vh) headings.push(hr);
    }
    // Each item's own caption ("ADVERTISEMENT" above the advert) is kept clear too (round 8, L1).
    for (const { mark } of this.marks.values()) {
      const c = mark.avoid;
      if (!c || !c.isConnected) continue;
      const cr = c.getBoundingClientRect();
      if (cr.width > 0 && cr.bottom > 0 && cr.top < vh) headings.push(cr);
    }
    const overHeading = (x: number, y: number, w: number, h: number) => headings.some((q) => x < q.right - 2 && q.left + 2 < x + w && y < q.bottom - 2 && q.top + 2 < y + h);
    // A link or button of the page under the chip (the sticky advert's chip over "Most read"):
    // tested where the chip would go, by what is actually drawn there (round 8, L1).
    const CONTROL = 'a[href], button, [role=button], [role=link], [role=switch], [role=checkbox], input, select, textarea, summary, label';
    // A small control can fit between all five point probes, especially
    // when only its bottom edge is under the tag. Measure nearby controls
    // once per positioning pass. Bound layout reads on long feeds and keep
    // the hit tests below for controls outside that budget.
    const controls: { el: Element; rect: DOMRect }[] = [];
    if (visible.length) {
      const items = document.querySelectorAll(CONTROL);
      for (let i = 0; i < Math.min(items.length, 256); i++) {
        const el = items[i]!;
        const rect = el.getBoundingClientRect();
        if (rect.width && rect.height && rect.bottom > 0 && rect.top < vh) controls.push({ el, rect });
      }
    }
    const overControl = (x: number, y: number, w: number, h: number, own: Element) => {
      for (const { el, rect } of controls) {
        if (x < rect.right + 1 && x + w > rect.left - 1 && y < rect.bottom + 1 && y + h > rect.top - 1 &&
            !own.contains(el)) return true;
      }
      for (const [px, py] of [[x + 3, y + 3], [x + w - 3, y + 3], [x + 3, y + h - 3], [x + w - 3, y + h - 3], [x + w / 2, y + h / 2]] as [number, number][]) {
        const top = this.pageTop(px, py);
        const ctl = top?.closest(CONTROL);
        // The item's own links do not count: the chip is about the item.
        if (ctl && !own.contains(ctl)) return true;
      }
      return false;
    };
    for (const { node, r, el, picture } of visible) {
      const tag = node.firstElementChild as HTMLElement | null;
      if (!tag) continue;
      // Never wider than the window, so both buttons always fit on screen.
      tag.style.maxWidth = `${Math.min(vw - 8, Math.max(160, Math.round(r.width)))}px`;
      const w = Math.min(tag.offsetWidth || 160, vw - 8);
      const h = tag.offsetHeight || 26;
      // A tab on the box's top edge, above it, so the chip never covers the item's own heading
      // or first line. Left-aligned first, then right-aligned (a unit at the right edge of the
      // window flips its chip to the left). Inside the box only when there is no room above,
      // and then at its right-hand end, away from a left-aligned heading.
      const xs = [clampX(r.left, w), clampX(r.right - w, w)];
      const free = (cx: number, cy: number) => cy >= 0 && cy + h <= vh && !clash(cx, cy, w, h) && !overHeading(cx, cy, w, h) && !overControl(cx, cy, w, h, el);
      // Candidates in order: above (left, then right), below (left, then right), down the box's
      // edges under its first line, then inside its top edge at the right-hand end. The first that is on screen, clear of other chips and clear of the page's
      // headings (the unit's own heading, or the next section's just above) wins.
      const cands: [number, number][] = [[xs[0], r.top - h - 3], [xs[1], r.top - h - 3], [xs[0], r.bottom + 3], [xs[1], r.bottom + 3]];
      // Keep a single row of controls with its picture, clear of the page's
      // introduction and the next card. The usual collision checks still apply.
      if (picture && r.height >= 3 * h) cands.unshift([xs[1], r.bottom - h - 4]);
      let x = xs[0];
      let y = r.top - h - 3;
      // Then down the box's right-hand and left-hand edges, below its first line and whatever
      // heading is at its top.
      for (let cy = Math.max(0, Math.round(r.top + 24)); cy + h <= Math.min(vh, r.bottom); cy += 6) cands.push([xs[1], cy], [xs[0], cy]);
      // Last, inside the top edge at the right-hand end.
      cands.push([xs[1], r.top + 4]);
      // When no place is clear of everything, a heading still wins over a link: first drop the
      // test for the page's links, then the one for other chips, before the last resort below.
      const onScreenClear = (cx: number, cy: number) => cy >= 0 && cy + h <= vh && !overHeading(cx, cy, w, h);
      const hit = cands.find(([cx, cy]) => free(cx, cy))
        ?? cands.find(([cx, cy]) => onScreenClear(cx, cy) && !clash(cx, cy, w, h))
        ?? cands.find(([cx, cy]) => onScreenClear(cx, cy));
      if (hit) [x, y] = hit;
      else {
        x = clampX(r.right - w, w);
        y = pushDown(x, Math.max(r.top + 4, 0), w, h);
      }
      // Inside the box, never push a tag out of it; a crowded small box keeps its tag on top.
      const off = y < r.top || y >= r.bottom ? Math.round(y - r.top) : Math.min(Math.round(y - r.top), Math.max(4, Math.round(r.height - h - 4)));
      // A chip whose place is on the page's own dialog (the item is beside it, the chip would
      // be over it) stays below the dialog: it is not drawn.
      if (this.onPageDialog(x + w / 2, r.top + off + h / 2)) {
        node.style.display = 'none';
        continue;
      }
      tag.style.top = `${off}px`;
      tag.style.left = `${Math.round(x - r.left)}px`;
      placed.push({ x, y: r.top + off, w, h });
    }
  }

  /** The page's topmost element at a point, ignoring Winnow's own layer. */
  private pageTop(x: number, y: number): Element | null {
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null;
    for (const e of document.elementsFromPoint(x, y)) if (e !== this.host) return e;
    return null;
  }

  /**
   * Is the item hidden under something else of the page at every one of a few points of its
   * visible part? (Something partly over it, such as a sticky header, leaves it showing.)
   */
  private covered(el: Element, r: DOMRect): boolean {
    const l = Math.max(0, r.left), t = Math.max(0, r.top), rr = Math.min(innerWidth, r.right), b = Math.min(innerHeight, r.bottom);
    if (rr - l < 2 || b - t < 2) return false; // off screen: nothing to test, nothing drawn anyway
    const pts: [number, number][] = [[(l + rr) / 2, (t + b) / 2], [l + 4, t + 4], [rr - 4, t + 4], [l + 4, b - 4], [rr - 4, b - 4]];
    let tested = 0;
    for (const [x, y] of pts) {
      const top = this.pageTop(x, y);
      if (!top) continue;
      tested++;
      if (el.contains(top) || top.contains(el)) return false;
    }
    return tested > 0;
  }

  /** Is this point on a dialog of the page's own (a modal, an alert dialog)? */
  private onPageDialog(x: number, y: number): boolean {
    const top = this.pageTop(x, y);
    return !!top?.closest(PAGE_DIALOG);
  }

  /** The first button of an item's chip (focus goes back there after an Undo). */
  buttonFor(el: Element): HTMLElement | null {
    return this.marks.get(el)?.node.querySelector('button') ?? null;
  }

  /** Move keyboard focus to the first chip's first button, in reading order. */
  focusFirst(): void {
    this.position();
    let best: { b: HTMLElement; top: number; left: number } | null = null;
    for (const { node } of this.marks.values()) {
      if (node.style.display === 'none') continue;
      const b = node.querySelector('button');
      if (!b) continue;
      const r = b.getBoundingClientRect();
      if (!best || r.top < best.top - 2 || (Math.abs(r.top - best.top) <= 2 && r.left < best.left)) best = { b, top: r.top, left: r.left };
    }
    best?.b.focus({ preventScroll: true });
  }

  destroy(): void {
    removeEventListener('scroll', this.onScroll, { capture: true });
    removeEventListener('resize', this.onScroll);
    clearInterval(this.timer);
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.host?.remove();
    this.host = null;
    this.layer = null;
    this.marks.clear();
  }
}
