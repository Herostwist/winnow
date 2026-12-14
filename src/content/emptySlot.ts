/**
 * "Empty ad slot": a hidden region that shows nothing apart from its disclosure caption —
 * typically an "Advertisement" label over a box the ad network never filled. These are
 * counted apart from filled adverts so the popup can say "3 ads hidden · 2 empty ad slots"
 * instead of claiming every one was an advert.
 *
 * The definition is deliberately simple and errs towards "not empty". A region is empty when
 *  - its text, once the disclosure label and generic ad-caption words are removed, has fewer
 *    than 3 letters or digits;
 *  - it contains no image or media element (img, picture, svg, video, canvas, object, embed)
 *    and no element with a CSS background image;
 *  - every frame inside it is blank: no src (or about:blank) and, when readable (same origin),
 *    no text or media of its own. A frame from another origin can't be looked into and always
 *    counts as content.
 *
 * It reads only the DOM and computed styles (no layout), so it also works on regions that are
 * already display:none. Results are cached per element for a couple of seconds because slots
 * fill asynchronously.
 */

const CAPTION =
  /(?<![\p{L}\p{N}])(advertisements?|adverts?|ads?|sponsored|sponsors?|promoted|promotion|anzeigen?|werbung|publicit[ée]s?|pubblicit[àa]|publicidad|reklam[ay]?|annon[cs]e?|annons|scroll to continue( with content)?|(story|article|content) continues below|continue reading below|close|report this ad|ad ?choices)(?![\p{L}\p{N}])|広告|광고|广告/giu;
const MEDIA = 'img, picture, svg, video, canvas, object, embed';
const MAX_STYLE_CHECKS = 150;
const TTL_MS = 2000;

const cache = new WeakMap<Element, { at: number; empty: boolean }>();

function meaningfulText(text: string, label: string | undefined): number {
  let t = text;
  if (label) t = t.split(label).join(' ');
  t = t.replace(CAPTION, ' ');
  return (t.match(/[\p{L}\p{N}]/gu) ?? []).length;
}

function hasBackgroundImage(root: Element | ShadowRoot): boolean {
  const view = root.ownerDocument!.defaultView;
  if (!view) return false;
  const els = [...(root instanceof Element ? [root] : []), ...root.querySelectorAll('*')].slice(0, MAX_STYLE_CHECKS);
  return els.some((e) => {
    const bg = view.getComputedStyle(e).backgroundImage;
    return !!bg && bg !== 'none';
  });
}

function frameIsBlank(f: HTMLIFrameElement): boolean {
  const src = (f.getAttribute('src') ?? '').trim();
  if (f.hasAttribute('srcdoc')) return false;
  if (src && !/^about:blank/i.test(src) && !/^javascript:/i.test(src)) return false;
  let doc: Document | null = null;
  try {
    doc = f.contentDocument;
  } catch {
    return false;
  }
  if (!doc) return false; // not readable: assume something is in it
  const body = doc.body;
  if (!body) return true;
  return meaningfulText(body.textContent ?? '', undefined) < 3 && !body.querySelector(MEDIA) && !body.querySelector('iframe');
}

/**
 * The element and what it draws, inside its components too (round 10, G5): the picture and the
 * headline of an advert built from web components sit in shadow roots, which neither
 * `querySelector` nor `textContent` enters. A closed root is read through the extension's own
 * API; one that cannot be read counts as content.
 */
function rootsOf(el: Element): (Element | ShadowRoot)[] | null {
  const out: (Element | ShadowRoot)[] = [el];
  let seen = 0;
  for (let i = 0; i < out.length; i++) {
    const n = out[i]!;
    for (const e of [...(n === el ? [el] : []), ...n.querySelectorAll('*')]) {
      if (++seen > 4000) return null;
      let sr = e.shadowRoot;
      if (!sr && e.localName.includes('-')) {
        try {
          sr = (chrome as unknown as { dom?: { openOrClosedShadowRoot?: (e: Element) => ShadowRoot | null } }).dom?.openOrClosedShadowRoot?.(e) ?? null;
        } catch {
          return null;
        }
      }
      if (sr) out.push(sr);
    }
  }
  return out;
}

/** Text as drawn: a component's own <style> and <script> are not words. */
function words(n: Element | ShadowRoot): string {
  if (n instanceof Element) return n.textContent ?? '';
  return [...n.childNodes].map((c) => (c instanceof Element && /^(STYLE|SCRIPT|TEMPLATE)$/.test(c.tagName) ? '' : c.textContent ?? '')).join(' ');
}

export function isEmptySlot(el: Element, label?: string): boolean {
  const now = performance.now();
  const hit = cache.get(el);
  if (hit && now - hit.at < TTL_MS) return hit.empty;
  let empty = false;
  try {
    const roots = el.matches(MEDIA) ? null : rootsOf(el);
    empty =
      !!roots &&
      roots.every((n) => !n.querySelector(MEDIA)) &&
      meaningfulText(roots.map(words).join(' '), label) < 3 &&
      [...roots.flatMap((n) => [...n.querySelectorAll('iframe')]), ...(el.matches('iframe') ? [el] : [])].every((f) => frameIsBlank(f as HTMLIFrameElement)) &&
      roots.every((n) => !hasBackgroundImage(n));
  } catch {
    empty = false;
  }
  cache.set(el, { at: now, empty });
  return empty;
}
