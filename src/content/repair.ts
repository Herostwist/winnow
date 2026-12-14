/**
 * Reversible changes to the site's own elements, made so that the page works once a pop-up the
 * user hid is gone: the ones the site's own Close button would have made (round 10, G1). Every
 * change is recorded per attribute or per inline property and undone in reverse order.
 */
type Entry =
  | { el: Element; attr: string; old: string | null }
  | { el: HTMLElement; prop: string; old: string; prio: string; bare: boolean };

export class Fixes {
  /** Keep an out-of-flow box laid out. Opacity and inert cover children
   * that opt back into visibility or sit in another browsing context. */
  concealFixed(el: Element, display: string): void {
    this.attr(el, 'inert', '');
    this.prop(el, 'transition-property', 'none');
    this.prop(el, 'visibility', 'hidden');
    this.prop(el, 'opacity', '0');
    this.prop(el, 'display', display);
  }
  // CSSOM serializes inline declarations again, losing spelling and order. Keep
  // the exact bytes only while the page has not also edited the attribute.
  private readonly styles = new Map<HTMLElement, { before: string | null; after: string | null }>();
  private readonly log: Entry[] = [];
  private readonly seen = new WeakMap<Element, Set<string>>();

  get size(): number {
    return this.log.length;
  }

  /** The first change of a thing records what it was; later changes of it keep that record. */
  private first(el: Element, key: string): boolean {
    const s = this.seen.get(el) ?? new Set<string>();
    this.seen.set(el, s);
    if (s.has(key)) return false;
    s.add(key);
    return true;
  }

  attr(el: Element, name: string, value: string | null): boolean {
    const old = el.getAttribute(name);
    if (old === value) return false;
    if (this.first(el, `@${name}`)) this.log.push({ el, attr: name, old });
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name, value);
    return true;
  }

  /** Set an inline property with `!important`, or remove it (value null). False: nothing changed. */
  prop(target: Element, prop: string, value: string | null): boolean {
    const el = target as HTMLElement;
    if (!el.style) return false;
    const old = el.style.getPropertyValue(prop);
    const prio = el.style.getPropertyPriority(prop);
    const before = el.getAttribute('style');
    const bare = before === null;
    if (value === null) {
      if (!old) return false;
      el.style.removeProperty(prop);
    } else {
      if (old === value && prio === 'important') return false;
      el.style.setProperty(prop, value, 'important');
    }
    const prior = this.styles.get(el);
    if (!prior || prior.after === before) this.styles.set(el, { before: prior ? prior.before : before, after: el.getAttribute('style') });
    if (this.first(el, prop)) this.log.push({ el, prop, old, prio, bare });
    return true;
  }

  undo(): void {
    const restored = new Set<HTMLElement>();
    for (const [el, state] of this.styles) {
      if (el.getAttribute('style') !== state.after) continue;
      if (state.before === null) el.removeAttribute('style');
      else el.setAttribute('style', state.before);
      restored.add(el);
    }
    this.styles.clear();
    for (const e of this.log.splice(0).reverse()) {
      if ('attr' in e) {
        if (e.old === null) e.el.removeAttribute(e.attr);
        else e.el.setAttribute(e.attr, e.old);
        this.seen.get(e.el)?.delete(`@${e.attr}`);
      } else {
        this.seen.get(e.el)?.delete(e.prop);
        if (restored.has(e.el)) continue;
        if (e.old) e.el.style.setProperty(e.prop, e.old, e.prio);
        else e.el.style.removeProperty(e.prop);
        if (e.bare && !e.el.getAttribute('style')) e.el.removeAttribute('style');
      }
    }
  }
}
