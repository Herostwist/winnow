/**
 * Round 9: rows and grids of plain logos: customers ("Trusted by"), partners, press ("As seen
 * in"), sponsors, funders and members of a project or an event, payment and certification
 * badges. Each cell is one smallish picture with next to no text, and the cells lead to
 * different places (or nowhere). Such a row says who stands behind the page; with no advert
 * label on or around it, no part of it is hidden (policy rule F20).
 *
 * The built-in model alone took such logos for banner adverts at 99% on a free-software
 * project's home page: one small linked picture after another, each leaving the site.
 */
import { box, isOffsite } from './dom.ts';

const PIC = 'img, svg, picture, object[type^="image"]';
const MAX_W = 340;
const MAX_H = 200;
const words = (e: Element) => (e.textContent ?? '').replace(/\s+/g, ' ').trim();

/** A disclosure above a group of linked logos cannot designate just the
 * first one. Return the exact paid block, null for an ambiguous group,
 * and undefined when this is not a shared logo row. */
export function captionedLogos(unit: Element, label: Element): Element | null | undefined {
  if (!unit.getElementsByTagName('img').item(2)) return undefined;
  const first = unit.querySelector('a[href] img')?.closest('a');
  if (!first || words(first)) return undefined;
  let row = first.parentElement;
  // A directory may put each provider inside its own list item. Only
  // follow a chain of picture wrappers, never climb past the label.
  for (let i = 0; row && row !== unit && row.childElementCount === 1 && i < 4; i++) {
    row = row.parentElement;
  }
  if (!row || !unit.contains(row) || row.contains(label) || row.childElementCount < 3 ||
      row.childElementCount > 120 || !logoRow(row)) return undefined;
  const group = row.parentElement;
  if (!group || group.firstElementChild !== label || group.childElementCount !== 2 ||
      !/^advertisement$/i.test(words(label)) || words(group) !== words(label) ||
      label.childElementCount || !label.matches('small,span,div,p') ||
      !group.matches('div,figure,section') || !row.matches('div,span') ||
      group.matches('[role],[tabindex],[aria-label],[onclick],[contenteditable]') ||
      group.querySelector('[role],[tabindex],[aria-live],[onclick],[contenteditable],[aria-controls]') ||
      group.shadowRoot || label.shadowRoot || row.shadowRoot) return null;
  for (const link of row.children) {
    const image = link.firstElementChild;
    if (!(link instanceof HTMLAnchorElement) || !/^https?:$/.test(link.protocol) ||
        !isOffsite(link.hostname) || link.shadowRoot || link.childElementCount !== 1 ||
        !image?.matches('img') || box(image).w < 16 || box(image).h < 10) return null;
  }
  return group;
}

/** Where the one logo in `c` leads (or its name, when it is not a link); null when `c` is no logo cell. */
function logoCell(c: Element): string | null {
  if (words(c).length > 40) return null;
  const pics = (c.matches(PIC) ? [c] : [...c.querySelectorAll(PIC)]).filter((p) => !p.parentElement?.closest('picture, svg'));
  const shown = pics.filter((p) => box(p).w >= 16 && box(p).h >= 10);
  // A picture that has not loaded has no size yet; its place still counts.
  const pic = shown[0] ?? pics[0];
  if (!pic || shown.length > 2) return null;
  const b = box(pic);
  if (b.w > MAX_W || b.h > MAX_H) return null;
  const links = new Set<string>();
  for (const a of [...(c.closest('a[href]') ? [c.closest('a[href]')!] : []), ...c.querySelectorAll('a[href]')]) links.add((a.getAttribute('href') ?? '').split(/[?#]/)[0]!);
  if (links.size > 1) return null;
  return [...links][0] || pic.getAttribute('src') || pic.getAttribute('alt') || pic.getAttribute('aria-label') || pic.innerHTML.slice(0, 80);
}

/** Is `row` a row or grid of at least three logos (three in four of its visible children)? */
function logoRow(row: Element): boolean {
  const n = row.childElementCount;
  if (n < 3 || n > 120) return false;
  const to = new Set<string>();
  let all = 0;
  let good = 0;
  for (const c of row.children) {
    const b = box(c);
    if (b.w < 10 || b.h < 8) continue;
    all++;
    const t = logoCell(c);
    if (t === null) continue;
    good++;
    to.add(t);
  }
  return good >= 3 && good >= 0.75 * all && to.size >= 3;
}

/** Is `el` a cell of a logo row, the row itself, or a block that holds little besides one? */
export function amongLogos(el: Element): boolean {
  if (logoCell(el) !== null) {
    // Its row: up to four levels up, through wrappers that hold this one cell.
    for (let c: Element = el, i = 0; i < 4 && c.parentElement && c.parentElement !== document.body; c = c.parentElement, i++) {
      if (logoRow(c.parentElement)) return true;
      if (logoCell(c.parentElement) === null) return false;
    }
    return false;
  }
  const pics = [...el.querySelectorAll(PIC)].filter((p) => !p.parentElement?.closest('picture, svg'));
  if (pics.length < 3 || pics.length > 120 || words(el).length > 200) return false;
  for (let c: Element | null = pics[0]!.parentElement, i = 0; c && i < 6; c = c.parentElement, i++) {
    if (logoRow(c)) return pics.filter((p) => c!.contains(p)).length >= 0.8 * pics.length;
    if (c === el) break;
  }
  return false;
}
