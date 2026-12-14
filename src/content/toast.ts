// A small on-page notice for runs started from the keyboard shortcut, where no popup is open to
// show progress: "Winnow: scanning…" at once, then the result ("3 ads hidden", "No ads found").
// It lives in Winnow's own overlay element (skipped by discovery), in a shadow root so the page's
// styles can't reach it, and speaks through one polite live region: two messages per run.
// Round 7: the notice is a popover in the browser's top layer, so nothing on the page (a sticky
// header, a cookie bar, the site's own modal) can paint over it; the result stays 4 s.
import { createOwnHost } from './dom.ts';
import { afterKeyUp, closeOnEscape } from './picker.ts';
import { adjacentResult } from './popupHide.ts';

const resultSelector = 'output,[role=status],[role=alert],[aria-live=polite],[aria-live=assertive]';
const CSS = `
.t{box-sizing:border-box;direction:ltr;overflow-wrap:anywhere;position:fixed;inset:auto 16px 16px auto;margin:0;border:0;overflow:visible;z-index:2147483647;max-width:min(360px,calc(100vw - 32px));
  font:500 13px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;color:#fff;background:#1f2a25;
  border-radius:8px;padding:9px 13px;box-shadow:0 4px 18px rgba(0,0,0,.28);opacity:0;transform:translateY(6px);
  pointer-events:none}
/* Shown at once (a fade-in reads as nothing for its first frames); faded only on the way out. */
.t:not(.on){transition:opacity .15s,transform .15s}
.t.on{opacity:1;transform:none}
.t.act{pointer-events:auto;display:flex;gap:12px;align-items:center}
.t.act span{min-width:0}
@media (max-width:360px){.t.act{flex-direction:column;align-items:flex-start;gap:6px}}
.t.act.compact,.t.act.slim{flex-direction:column;align-items:flex-start;gap:6px;max-width:min(280px,65vw)}
.t.act.slim{max-width:min(220px,50vw)}
.t button{max-width:100%;overflow-wrap:anywhere;flex:none;font:600 13px/1 system-ui,-apple-system,"Segoe UI",sans-serif;min-height:28px;padding:5px 12px;border-radius:6px;border:1px solid #9fd3b8;background:transparent;color:#d7f5e6;cursor:pointer}
.t button:focus-visible{outline:2px solid #fff;outline-offset:2px}
@media (prefers-reduced-motion:reduce){.t:not(.on){transition:none}}
@media print{.t{display:none!important}}
`;

export class Toast {
  private host: HTMLElement | null = null;
  private box: HTMLElement | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  show(text: string, holdMs = 0): void {
    this.ensure();
    clearTimeout(this.timer);
    closeOnEscape(null);
    this.box!.classList.remove('act');
    this.box!.textContent = text;
    this.open();
    if (holdMs > 0) this.timer = setTimeout(() => this.close(), holdMs);
  }

  /**
   * A message with one button ("Hidden on this site · Undo"). Round 8 (N3, N17):
   *  - it always closes after `holdMs`, wherever focus or the pointer is; Esc closes it at once;
   *  - focus moves to the button only when asked (`focus`: the action was taken with the
   *    keyboard). After a mouse action focus stays where it was, so Space and Enter keep their
   *    ordinary meaning on the page and press the button only once the user tabs to it;
   *  - after the button is pressed, focus goes to `returnTo` (where it was before the action).
   * The returned function dismisses only this notice, never one that replaced it.
   */
  action(text: string, label: string, onClick: () => void, holdMs = 8000, focus = false, returnTo: HTMLElement | (() => HTMLElement | null) | null = null, pending?: string) {
    this.ensure();
    clearTimeout(this.timer);
    const msg = document.createElement('span');
    msg.textContent = pending ?? text;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    this.returnTo = returnTo;
    btn.addEventListener('click', () => {
      clearTimeout(this.timer);
      const back = this.returnTo;
      this.returnTo = null;
      onClick();
      // The button is gone now (the notice shows the outcome): put focus back where it was
      // rather than let it fall to <body>.
      const el = typeof back === 'function' ? back() : back;
      try {
        if (el?.isConnected) el.focus({ preventScroll: true });
        else if (this.focusInside()) (this.root()?.activeElement as HTMLElement | null)?.blur();
      } catch {}
    });
    this.box!.replaceChildren(msg, document.createTextNode(' '), btn);
    this.box!.classList.add('act');
    this.open();
    if (focus) {
      try {
        btn.focus({ preventScroll: true });
      } catch {}
    }
    this.timer = setTimeout(() => this.close(), pending ? 15000 : holdMs);
    closeOnEscape(() => this.close());
    const dismiss = () => {
      if (this.box?.contains(btn)) this.destroy();
    };
    // Keep the same button and keyboard focus during the page checks.
    // Escape, Undo or a newer notice must always win over a late success.
    return Object.assign(dismiss, {
      confirm: () => {
        if (!pending || !this.box?.classList.contains('on') || !this.box.contains(btn)) return;
        msg.textContent = text;
        this.position();
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.close(), holdMs);
      },
    });
  }

  private returnTo: HTMLElement | (() => HTMLElement | null) | null = null;

  private root(): ShadowRoot | null {
    const r = this.box?.getRootNode();
    return r instanceof ShadowRoot ? r : null;
  }

  private focusInside(): boolean {
    const a = this.root()?.activeElement;
    return !!a && !!this.box?.contains(a);
  }

  private open(): void {
    const b = this.box!;
    try {
      if (!b.matches(':popover-open')) b.showPopover();
    } catch {
      /* no popover support: the fixed box with the top z-index still shows */
    }
    b.classList.add('on');
    this.position();
    addEventListener('resize', this.position);
    addEventListener('focusin', this.protectFocus, true);
    addEventListener('scroll', this.scrolled, true);
    addEventListener('click', this.activated, true);
    // Results can be filled in place or revealed by styling a wrapper.
    // Only follow known result branches for class/style changes. Keep a
    // few recently changed paragraphs and the action's plain receipt clear
    // too, without treating every div on the page as a result.
    this.results ??= new MutationObserver(records => {
      let changed = false;
      const recent = performance.now() <= this.actionUntil;
      let adjacent: HTMLElement | null | undefined;
      for (const record of records) {
        const el = record.target instanceof Element ? record.target : record.target.parentElement;
        if (!el || el === this.host) continue;
        if (record.type === 'attributes') {
          if (!changed && (this.branches.has(el) || el.matches(resultSelector))) changed = true;
          continue;
        }
        if (!changed && (el.closest(resultSelector) || [...record.addedNodes].some(node =>
          node instanceof Element && (node.matches(resultSelector) || node.querySelector(resultSelector))))) changed = true;
        if (!recent) continue;
        // Resolve once per batch, after the site may have inserted a
        // new receipt or replaced its contents. No page text is needed.
        if (adjacent === undefined) {
          // A delegated handler can replace the button before filling
          // the same receipt. Retain only the original element in that case.
          adjacent = this.actionControl?.isConnected ? adjacentResult(this.actionControl) ?? null : this.actionReceipt;
        }
        let reply: HTMLElement | null = el.closest('p');
        if (!reply && record.addedNodes[0] instanceof HTMLParagraphElement) reply = record.addedNodes[0];
        if (!reply && adjacent) {
          if (adjacent.contains(el) && el instanceof HTMLElement) reply = el;
          else if (adjacent.parentElement === el && [...record.addedNodes].includes(adjacent)) reply = adjacent;
        }
        if (!reply || reply.isContentEditable || !reply.isConnected) continue;
        this.replies.add(reply);
        if (this.replies.size > 8) this.replies.delete(this.replies.values().next().value!);
        changed = true;
      }
      if (changed) this.recheck();
    });
    this.results.observe(document, {
      subtree: true, childList: true, characterData: true,
      attributeFilter: ['hidden', 'role', 'aria-live', 'aria-hidden', 'class', 'style'],
    });
  }

  private results?: MutationObserver;
  private readonly branches = new Set<Element>();
  private readonly replies = new Set<HTMLElement>();
  private actionUntil = 0;
  private actionControl: Element | null = null;
  private actionReceipt: HTMLElement | null = null;
  private readonly activated = (event: MouseEvent): void => {
    if (!event.isTrusted || event.target === this.host) return;
    this.actionUntil = performance.now() + 3000;
    const target = event.composedPath()[0];
    this.actionControl = target instanceof Element ? target.closest('button, [role=button], input:is([type=button],[type=submit]), a[href]') : null;
    this.actionReceipt = this.actionControl ? adjacentResult(this.actionControl) ?? null : null;
  };
  private frame = 0;
  private scrollTimer?: ReturnType<typeof setTimeout>;

  private readonly scrolled = (): void => {
    clearTimeout(this.scrollTimer);
    this.scrollTimer = setTimeout(this.recheck, 110);
  };

  private readonly recheck = (): void => {
    if (!this.frame) this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.place(true);
    });
  };

  private unwatch(): void {
    removeEventListener('resize', this.position);
    removeEventListener('focusin', this.protectFocus, true);
    removeEventListener('scroll', this.scrolled, true);
    removeEventListener('click', this.activated, true);
    this.actionUntil = 0;
    this.actionControl = null;
    this.actionReceipt = null;
    this.replies.clear();
    this.branches.clear();
    this.results?.disconnect();
    clearTimeout(this.scrollTimer);
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private readonly protectFocus = (event: FocusEvent): void => {
    const target = event.composedPath()[0];
    if (!(target instanceof Element) || !this.box || this.box.contains(target)) return;
    const r = target.getBoundingClientRect(), n = this.box.getBoundingClientRect();
    if (r.bottom > n.top && r.right > n.left && r.top < n.bottom && r.left < n.right) this.position();
  };

  /** A refusal can point to the site's Close button. A skipped rule can
   * restore a whole frame. Try each corner before covering either one. */
  private readonly position = (): void => this.place(false);

  private place(keepClearPosition: boolean): void {
    const b = this.box;
    if (!b?.isConnected) return;
    const controls: DOMRect[] = [];
    const selector = 'button,a[href],input,textarea,select,summary,iframe,[role=button],[role=switch],[contenteditable=true],' + resultSelector;
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const focused = active && active !== document.body && !b.contains(active) ? active.getBoundingClientRect() : null;
    // Prioritise results and overlays even on a page with thousands of
    // earlier links. Count a control once, including a wrapped inline link.
    const seen = new Set<Element>();
    this.branches.clear();
    const collect = (elements: Iterable<Element>, budget: number, result = false) => {
      for (const el of elements) {
        if (seen.size >= 300 || controls.length >= 400 || budget-- <= 0) break;
        if (seen.has(el)) continue;
        seen.add(el);
        if (result) {
          for (let node: Element | null = el, i = 0; node && i < 12; node = node.parentElement, i++) {
            this.branches.add(node);
          }
        }
        // Concealed fixed dialogs can retain their original geometry.
        // Their invisible buttons must not displace Undo onto a live link.
        if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
        for (const r of el.getClientRects()) {
          if (r.width && r.height && r.bottom > 0 && r.top < innerHeight) controls.push(r);
          if (controls.length >= 400) break;
        }
      }
    };
    collect(this.replies, 8, true);
    collect(document.querySelectorAll(resultSelector), 40, true);
    for (const root of document.querySelectorAll('dialog[open],[role=dialog],[popover]:popover-open')) {
      if (seen.size >= 200) break;
      collect(root.querySelectorAll(selector), 200);
    }
    collect(document.querySelectorAll(selector), 200);
    // Hit-test through the notice itself. This also finds late controls
    // beyond the scan limit and buttons inside open web components.
    const under = (x: number, y: number): boolean => {
      for (const el of document.elementsFromPoint(x,y)) {
        if (el === this.host) continue;
        if (el.matches(selector)) return true;
        if (el.shadowRoot?.elementsFromPoint(x,y).some(e => e.matches(selector))) return true;
      }
      return false;
    };
    let best = Infinity;
    let placement = '';
    let bestSize = '';
    const setSize = (size: string) => {
      b.classList.toggle('compact', size === 'compact');
      b.classList.toggle('slim', size === 'slim');
    };
    const fit = (x: number, y: number, width: number, height: number): number => {
      const overlaps = (r: DOMRect) => x < r.right + 4 && y < r.bottom + 4 &&
        x + width > r.left - 4 && y + height > r.top - 4;
      let hits = controls.filter(overlaps).length;
      if (focused && overlaps(focused)) hits += controls.length + 2;
      if (!hits && [0.1,0.5,0.9].some(dx => [0.25,0.75].some(dy => under(x+width*dx,y+height*dy)))) hits++;
      return hits;
    };
    if (keepClearPosition) {
      const r = b.getBoundingClientRect();
      if (!fit(r.x,r.y,r.width,r.height)) return;
    }
    // Between the preferred rows, the first clear position is just below
    // a control. Walk its bottom edge past any overlapping controls. This
    // also finds narrow gaps when a different font adds a line of text.
    const ordered = (focused ? [...controls, focused] : controls).sort((a, b) => a.top - b.top);
    function* gaps(x: number, width: number, height: number, bottom: number) {
      let y = 16;
      for (const r of ordered) {
        if (x >= r.right + 4 || x + width <= r.left - 4) continue;
        if (y + height <= r.top - 4 && y > 16) yield y;
        y = Math.max(y, Math.ceil(r.bottom + 4));
        if (y > bottom) return;
      }
      if (y > 16) yield y;
    }
    // Prefer a corner, then a gap between toolbars. A dense column of
    // links can fill every row while leaving room beside it for Undo.
    // Half-width can add enough wrapped lines to cover a button below
    // the receipt. Try fitting beside the receipt at a wider size first.
    for (const size of ['', 'compact', 'slim']) {
      if (size && (!b.classList.contains('act') || innerWidth > 720)) break;
      setSize(size);
      const { width, height } = b.getBoundingClientRect();
      if (size && height > innerHeight - 32) break;
      const bottom = Math.max(16, innerHeight - height - 16);
      const rows = [bottom, 16];
      if (bottom > 16) {
        for (const fraction of [.8, .2, .5]) rows.push(Math.round(16 + fraction * (bottom - 16)));
      }
      const rightX = (document.documentElement.clientWidth || innerWidth) - width - 16;
      function* candidates() {
        for (const y of rows) for (const left of [false, true]) yield { y, left };
        for (const left of [false, true]) {
          for (const y of gaps(left ? 16 : rightX, width, height, bottom)) yield { y, left };
        }
      }
      for (const { y, left } of candidates()) {
        const x = left ? 16 : rightX;
        const hits = fit(x,y,width,height);
        if (hits >= best) continue;
        const anchored = y === bottom && bottom > 16;
        placement = [anchored ? 'auto' : y + 'px', left ? 'auto' : '16px',
          anchored ? '16px' : 'auto', left ? '16px' : 'auto'].join(' ');
        if (!hits) { b.style.inset = placement; return; }
        best = hits;
        bestSize = size;
      }
    }
    setSize(bestSize);
    b.style.inset = placement;
  }

  private close(): void {
    this.unwatch();
    const b = this.box;
    closeOnEscape(null);
    if (!b) return;
    // Focus was on the notice's button: put it back where it was before the action.
    if (this.focusInside()) {
      const back = typeof this.returnTo === 'function' ? this.returnTo() : this.returnTo;
      try {
        // A frame would hear the rest of the key press that closed the notice (round 10, G9).
        if (back instanceof HTMLIFrameElement && back.isConnected) afterKeyUp(() => back.focus({ preventScroll: true }));
        else if (back?.isConnected) back.focus({ preventScroll: true });
        else (this.root()!.activeElement as HTMLElement).blur();
      } catch {}
    }
    this.returnTo = null;
    b.classList.remove('on', 'act');
    setTimeout(() => {
      if (b.classList.contains('on')) return;
      try {
        if (b.matches(':popover-open')) b.hidePopover();
      } catch {}
    }, 200);
  }

  destroy(): void {
    this.unwatch();
    clearTimeout(this.timer);
    closeOnEscape(null);
    this.host?.remove();
    this.host = this.box = null;
  }

  private ensure(): void {
    // A closed dialog can still be connected. Its old notice is no longer
    // visible or focusable, even as a popover.
    const parent = topModal() ?? document.documentElement;
    if (this.host?.parentElement === parent && this.box) return;
    this.host?.remove();
    this.host = createOwnHost();
    this.host.setAttribute('data-winnow-toast', '');
    const shadow = this.host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    this.box = document.createElement('div');
    this.box.className = 't';
    this.box.setAttribute('popover', 'manual');
    this.box.setAttribute('role', 'status');
    this.box.setAttribute('aria-live', 'polite');
    shadow.append(style, this.box);
    // Inside the site's open modal dialog, if any: outside it the notice would be inert.
    parent.append(this.host);
  }
}

function topModal(): HTMLDialogElement | null {
  let found: HTMLDialogElement | null = null;
  try {
    for (const d of document.querySelectorAll('dialog[open]')) if (d.matches(':modal')) found = d as HTMLDialogElement;
  } catch {
    /* :modal unsupported */
  }
  return found;
}
