/**
 * What may go with an advert (round 10, B4): the box an advert's frame or slot grows to may
 * hold only the advert and its own furniture: its label, a line such as "Article continues
 * below this ad", a "Why this ad?" or close control, a link about the advertising, empty
 * wrappers. Anything else shown in the box is the site's and stops the growth: a link, a
 * button or field, a heading, topic or share links, a comments control, a weather box, words
 * that do not name the advert. Found on real news pages: "Follow us" buttons, a "Start the
 * conversation" button and an article's topic links went with the advert above or below them.
 */
import { AD_INFO_ARIA, AD_INFO_NAME, classifyLabel, onlyReadOn } from '../shared/labels.ts';
import { shopCardAround } from './shop.ts';
import { captionedLogos } from './logos.ts';
import { siteKey } from '../shared/patterns.ts';
import { redirectTarget } from '../shared/urls.ts';
import { box, type Box, classifyEmbed, FORM_CONTROL, hasAdName, hostOfUrl, isAdShaped, isOffsite, shown } from './dom.ts';

// A whole line or control, never a keyword in a headline about advertising.
const AD_ACTION = /^(?:(?:remove|disable|hide|close|dismiss|report|skip|stop|block) (?:this |the |all )?ad(?:vert(?:isement)?)?s?|advertise (?:here|with us)|subscribe (?:for |to )(?:an? )?ad-free(?: \S+){0,3}|(?:your )?(?:video|content) (?:will )?resumes? in \d+ seconds?|skip(?: ad)? in \d+(?: seconds?)?)$/i;
const AD_LINE = /^(?:(?:ads?|sponsored|advertisement) by .{1,48}|advertisement[.:\s]+(?:this )?content (?:is |was )?paid for by .{1,150})$/i;
const CLOSE = /^(?:[×✕✖xX⋮…]|close|dismiss|hide|report|skip|schließen|fermer|cerrar|chiudi|sluiten|zamknij|stäng|luk|lukk|sulje|fechar)$/i;
const SKIP = /^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE|LINK|META|BR|WBR|HR)$/i;
const CONTROL = 'button, [role=button], input:not([type=hidden]), select, textarea, summary, [role=link], [role=tab]';
// Icons in site controls can consist of punctuation alone. Neither their text
// nor their size establishes whether they belong to the advert.
const WIDGET = '[tabindex]:not([tabindex="-1"]), [contenteditable=true], [role=switch], [role=checkbox], [role=radio], [role=slider], [role=menuitem], [role=combobox], [role=option], [role=textbox]';
const INTERACTIVE = CONTROL + ', ' + WIDGET;
const LIVE_NOTICE = '[role=status], [role=alert], [aria-live]:not([aria-live=off])';

/** An independent control, component or local destination, even while hidden. */
export function siteControl(el: Element): boolean {
  if (el.shadowRoot || el.localName.includes('-') || el.matches(INTERACTIVE + ', details')) return true;
  return el.matches('a[href]') && !isOffsite(hostOfUrl(el.getAttribute('href')));
}

const HEADING = 'h1, h2, h3, h4, h5, h6, [role=heading]';
/** The line under a paid widget that names the company behind it ("What is …?", "Powered by …"). */
const CREDIT = /^(?:what is|powered by|recommended by|provided by|by)\s+\S.{0,30}$/i;
/** More than this beside an advert is not furniture. */
const MAX_NODES = 250;

/** Do these words only name the advert, or dismiss it? */
function ofTheAdvert(text: string): boolean {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(t)) return true;
  if (/^(?:from our partners|around the web|from the web|promoted links|sponsored links)$/i.test(t) || CLOSE.test(t) || classifyLabel(t)?.strength === 'strong' || AD_INFO_NAME.test(t) || onlyReadOn(t)) return true;
  return AD_ACTION.test(t) || AD_LINE.test(t);
}

/** A new notice or action beside a collapsed banner must be visible
 * before the next paint. Leave the advert's own lines to the normal scan. */
export function siteAddition(node: Node): boolean {
  if (node instanceof Text) return !ofTheAdvert(node.data);
  if (!(node instanceof Element) || SKIP.test(node.tagName)) return false;
  return !ofTheAdvert(node.textContent ?? '') || addsControl(node);
}

export function addsControl(node: Node): boolean {
  if (!(node instanceof Element) || SKIP.test(node.tagName)) return false;
  if (siteControl(node) || node.matches(LIVE_NOTICE)) return true;
  // A wrapper with no text can still introduce a menu, icon button or
  // empty live region. Bound the inspection as for an initial placement.
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT);
  let count = 0;
  for (let e = walker.nextNode(); e; e = walker.nextNode()) {
    if (++count > MAX_NODES || siteControl(e as Element) || (e as Element).matches(LIVE_NOTICE)) return true;
  }
  return false;
}

function nameOf(el: Element): string {
  const child = el.querySelector('[aria-label], [title], img[alt]');
  return (el.getAttribute('aria-label') || el.getAttribute('title') || child?.getAttribute('aria-label') || child?.getAttribute('alt') || child?.getAttribute('title') || el.textContent || '').trim();
}

// Only accept a sponsor's link when it actually belongs to the framed offer. A
// second unrelated link, a headline or a widget beside it is still site content.
function offerParts(outer: Element, inner: readonly Element[]): Set<Element> {
  const parts = new Set<Element>();
  const copy = (outer.textContent ?? '').trim();
  if (copy.length > 200 || !/^sponsored/i.test(copy) || !inner.some((e) => e.matches('iframe') || e.querySelector('iframe'))) return parts;
  const label = outer.querySelector('small, span');
  if (!label || !/^sponsored(?: by .{1,50})?$/i.test((label.textContent ?? '').trim())) return parts;
  const links = outer.querySelectorAll('a[href]');
  if (links.length !== 1) return parts;
  const a = links[0]!;
  const host = hostOfUrl(a.getAttribute('href'));
  if (!isOffsite(host)) return parts;
  const brand = siteKey(host).split('.')[0]!;
  const matchesBrand = (s: string) => brand.length >= 4 && s.toLowerCase().replace(/\s/g, '').includes(brand);
  const name = nameOf(a);
  if (matchesBrand(name) && (/^(?:shop|buy|visit|order|try)\b/i.test(name) || (a.querySelector('img') && matchesBrand(label.textContent ?? '')))) parts.add(a);
  if (/^(?:learn more|shop now|find out more)$/i.test(name)) {
    const detail = a.previousElementSibling;
    const heading = detail?.querySelector('b,strong');
    if (detail && heading && matchesBrand(heading.textContent ?? '') && !detail.querySelector('a, button, input, iframe, img, svg, [role]') && /[$€£%]/.test(detail.textContent ?? '')) {
      parts.add(a);
      parts.add(detail);
    }
  }
  return parts;
}

/** A frame that stands in an ad slot: titled as an advert, or ad-sized or ad-named and no titled embed. */
export function slotFrame(f: Element): boolean {
  const e = classifyEmbed(f.getAttribute('title') || f.getAttribute('aria-label') || '');
  if (e) return e === 'ad';
  return isAdShaped(box(f)) || hasAdName(f, f.parentElement, f.parentElement?.parentElement ?? null);
}

/** Is this box an advert's slot: every frame in it stands in a slot, or it has none and is named as one? */
export function isSlot(el: Element): boolean {
  const frames = el.matches('iframe') ? [el] : [...el.querySelectorAll('iframe')].filter((f) => box(f).w * box(f).h >= 2500);
  return frames.length ? frames.every(slotFrame) : hasAdName(el, el.firstElementChild);
}

/**
 * An unlabelled region whose frame stands in a slot, with something of the site's beside it: a
 * block first found for its links, into which an advert was loaded later. It is never hidden
 * (F23); it is looked at afresh, so the advert becomes a region of its own.
 */
export function slotAndSite(el: Element): boolean {
  if (el.matches('iframe')) return false;
  const frames = [...el.querySelectorAll('iframe')].filter((f) => box(f).w * box(f).h >= 2500);
  return frames.length > 0 && frames.every(slotFrame) && siteBeside(el, frames);
}

/** The image and headline can name the same offer while attributing the
 * click to different parts of the creative. Never discard an item ID,
 * a fragment, an opaque destination, or a link inside a tracking URL. */
function sameOffer(picture: Element, title: Element): boolean {
  const imageHref = picture.getAttribute('href');
  const textHref = title.getAttribute('href');
  if (!imageHref || !textHref || !isOffsite(hostOfUrl(textHref))) return false;
  if (textHref === imageHref) return true;
  if (!imageHref.includes('utm_content=') || !textHref.includes('utm_content=')) return false;
  const target = (href: string) => {
    const u = new URL(href, document.baseURI);
    const tags = u.searchParams.getAll('utm_content');
    if (u.pathname === '/' || redirectTarget(u) || tags.length !== 1 ||
        !/^[\w-]{1,48}$/.test(tags[0]!)) return null;
    u.searchParams.delete('utm_content');
    return u.href;
  };
  try {
    const imageTarget = target(imageHref);
    return !!imageTarget && imageTarget === target(textHref);
  } catch {
    return false;
  }
}

// A disclosure can end with an off-site info symbol. Require a self-contained
// linked picture and matching title before assigning the symbol to that
// offer. A named control or a link back to this site is independent.
function offerInfoSymbol(el: Element, picture: Element, outer: Element): boolean {
  if (!(el instanceof HTMLAnchorElement) || el.textContent?.trim() !== 'ⓘ' ||
      el.childNodes.length !== 1 || el.matches('[role],[aria-label],[title],[onclick],[tabindex],[download],[contenteditable]') ||
      !isOffsite(hostOfUrl(el.getAttribute('href')))) return false;
  const title = el.previousElementSibling;
  return !!title && el.parentElement === outer && picture.nextElementSibling === title &&
    !!adjacentCaption(picture) && offerHeadline(picture, title);
}

/** A responsive truncation may rewrite this link's text repeatedly. Use
 * the same ownership check on both discovery and subsequent mutations. */
export function offerHeadline(picture: Element, title: Element): boolean {
  return title.matches('a[href]') && sameOffer(picture, title) &&
    !title.childElementCount && !title.shadowRoot &&
    !title.matches('[role],[onclick],[aria-label],[aria-haspopup],[aria-controls],[aria-labelledby],[aria-expanded]') &&
    !!title.textContent?.trim();
}

/**
 * Does `outer` show something of the site's beside the parts in `inner`? An icon's
 * accessible name matters even when its visible text consists entirely of symbols.
 */
export function siteBeside(outer: Element, inner: readonly Element[], label: Element | null = null): boolean {
  let nodes = 0;
  const offer = offerParts(outer, inner);
  // Use the same test when collapsing a wrapper as when choosing it.
  // Otherwise the later collapse can hide the neighbour we just spared.
  const banner = inner.length === 1 && inner[0]!.matches('a[href]') &&
    inner[0]!.querySelector('img') && (label || adjacentCaption(inner[0]!));
  if (banner) {
    // A standalone figure has its own boundary. Leave the surrounding
    // publisher section in the flow, including its padding, so adding a
    // notice only moves the article by the size of the notice. Apply the
    // same boundary when grouping empty space after the picture goes.
    if (outer.matches('section') && outer.childElementCount === 2 && outer.firstElementChild === banner &&
        outer.lastElementChild?.matches('figure') && outer.lastElementChild.contains(inner[0]!) &&
        adjacentCaption(inner[0]!) === banner && outer.querySelectorAll('a[href]').length === 1 &&
        !outer.querySelector(CONTROL)) return true;
    for (let n = inner[0]!.parentElement; n && outer.contains(n); n = n.parentElement) {
      if (n.shadowRoot || n.matches('article, [role=article]')) return true;
    }
  }
  const visit = (el: Element): boolean => {
    if (inner.includes(el) || el === label || offer.has(el)) return false;
    if (SKIP.test(el.tagName)) return el.matches('hr') && !inertBreak(el);
    if (++nodes > MAX_NODES) return true;
    const holds = inner.some((i) => el.contains(i)) || (!!label && el.contains(label));
    if (!holds) {
      // An independent component can populate its own shadow tree later.
      // Its host may still have zero size when the page first arrives.
      if (el.shadowRoot || el.localName.includes('-') || (el.matches(WIDGET) && !el.matches(CONTROL + ', a[href]'))) return true;
      // A plain sibling after a picture can become a shadow host later.
      // Attaching a root alone emits no mutation on the document.
      if (banner && el.matches('div, span, aside, section, article') &&
          !el.childElementCount && !el.textContent?.trim()) return true;
      if (el.matches(LIVE_NOTICE)) return true;
      const b = box(el);
      const flat = getComputedStyle(el).display === 'contents';
      // Responsive actions can appear through CSS alone. Never discard a
      // control just because it or its wrapper currently has no layout.
      if (!flat && (b.w < 2 || b.h < 2 || !shown(el))) {
        // A responsive panel or the next slide can appear through CSS
        // alone. Its copy and controls still belong to the publisher.
        return addsControl(el) || !ofTheAdvert(el.textContent ?? '');
      }
      // Even a plain "Close" can belong to another form or popover.
      if (el.matches('[aria-labelledby], [aria-haspopup], [aria-expanded], [aria-controls], [form], [formaction], [popovertarget], [commandfor]') ||
          (el instanceof HTMLButtonElement && el.form && !outer.contains(el.form))) return true;
      // A linked headline and the picture above it can be the two
      // targets of one creative. Require the same merchant destination
      // and only plain headline text. Keep any other destination or action.
      if (banner && (el.matches('a[href]') || (el.matches(HEADING) && el.childElementCount === 1))) {
        const title = el.matches('a[href]') ? el : el.firstElementChild!;
        if (offerHeadline(inner[0]!, title) && title.textContent!.trim() === el.textContent?.trim()) return false;
      }
      if (el.matches('iframe')) return b.w * b.h >= 2500 && !slotFrame(el);
      const link = el.matches('a[href]');
      if (link || el.matches(CONTROL)) {
        if (b.w < 2 || b.h < 2) return false; // a skip link for screen readers
        if (el.matches(FORM_CONTROL)) return true;
        const name = nameOf(el);
        const href = link ? (el.getAttribute('href') ?? '') : '';
        const offsite = link && isOffsite(hostOfUrl(href));
        if (AD_INFO_NAME.test(name) || AD_INFO_ARIA.test(el.getAttribute('aria-label') ?? '')) return false;
        if (banner && offerInfoSymbol(el, inner[0]!, outer)) return false;
        if (link && !offsite && href && href !== '#') {
          // A publisher's subscription or rates link is independent. An
          // invitation in the slot's caption line can still go with it.
          const line = el.parentElement;
          return !(line && line.childElementCount === 2 && adjacentCaption(el) && /^advertise (?:here|with us)$/i.test(name));
        }
        if (AD_ACTION.test(name)) return false;
        if (banner && (href === '#' || /^(?:report|⋮|…)$/i.test(name))) return true;
        if (name) {
          if (CLOSE.test(name)) return false;
          const privacy = /^privacy$/i.test(name) && /^ads by /i.test(el.previousElementSibling?.textContent?.trim() ?? '');
          const credit = /^(?:promoted|sponsored) links$/i.test(name) || CREDIT.test(name);
          return !(offsite && b.h <= 40 && (credit || privacy));
        }
        // A tiny overlaid close/info control, or a dummy icon link beside the label.
        return !(b.w <= 24 && b.h <= 24 && (getComputedStyle(el).position === 'absolute' || href === '#'));
      }
      if (el.matches(HEADING) && !ofTheAdvert(el.textContent ?? '')) return true;
      if (/^(?:IMG|PICTURE|VIDEO|AUDIO|CANVAS|SVG)$/i.test(el.tagName)) return b.w >= 64 && b.h >= 64 && !hasAdName(el, el.parentElement);
    }
    for (const n of el.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) {
        const t = (n as Text).data;
        // A service notice can use display:contents. Its text is visible
        // even though the element itself has no measurable box.
        if (t.trim() && !ofTheAdvert(t) && (banner || (shown(el) && box(el).w >= 2 && box(el).h >= 2))) return true;
      } else if (n instanceof Element && visit(n)) return true;
    }
    return false;
  };
  return visit(outer);
}

/**
 * A picture and its label often already form a complete card one or more levels
 * below the proposed region. Grow that card only over its own furniture. An
 * image, title and price inside the same product card stay together.
 */
export function picturePart(unit: Element, label: Element): Element {
  if (unit === label || !unit.contains(label)) return unit;
  for (let p = label.parentElement; p && p !== unit; p = p.parentElement) {
    const image = p.querySelector('a[href] img');
    if (!image || box(image).w < 100 || box(image).h < 50) continue;
    const href = image.closest('a')!.getAttribute('href');
    if (!isOffsite(hostOfUrl(href))) return unit;
    let best: Element = p;
    while (best !== unit && best.parentElement) {
      const parent: Element = best.parentElement;
      // A custom element can draw controls separately from the light DOM.
      // Never grow past the card inside it to the host or its wrapper.
      if (parent.shadowRoot || parent.localName.includes('-')) break;
      // A masked sibling can be the next slide. Keep its destination
      // independent even while it has no layout. A reel of paid cards
      // is checked separately once each disclosure can be verified.
      const other = [...parent.querySelectorAll('a[href]')].filter(a => !best.contains(a));
      if (other.some(a => a.querySelector('img') && a.getAttribute('href') !== href)) break;
      const related = other.filter(a => a.getAttribute('href') === href);
      if (siteBeside(parent, [best, ...related])) break;
      best = parent;
    }
    return best;
  }
  return unit;
}

/** Shared shape test for choosing a boundary and measuring a responsive slot. */
export function widePicture(b: Box): boolean {
  return b.w >= 300 && b.h >= 80 && b.w >= 2.5 * b.h;
}

/**
 * The clickable surface of a banner may contain inline styling, a short
 * call to action or a decorative icon. Require a single substantial
 * picture, without any other destination, interactive widget or prose.
 * The gate checks its actual size and distance from the caption.
 */
export function bannerPicture(link: Element): Element | null {
  if (link.shadowRoot || link.matches('[role], [aria-haspopup], [aria-expanded], [aria-controls]')) return null;
  const words = (link.textContent ?? '').trim().replace(/\s+/g, ' ');
  if (words && !/^(?:shop now|buy now|order now|book now|learn more|find out more)$/i.test(words)) return null;
  let picture: Element | null = null;
  let count = 0;
  for (const el of link.querySelectorAll('*')) {
    if (++count > 20 || el.shadowRoot || !el.matches('img,picture,source,span,strong,b,em,i,small,br,wbr') ||
        el.matches('[tabindex],[onclick],[contenteditable],[aria-haspopup],[aria-expanded],[aria-controls],[aria-labelledby]')) return null;
    if (el.matches('[role]:not([role=none],[role=presentation],[role=img])')) return null;
    if (!el.matches('img')) continue;
    const b = box(el);
    if (b.w > 0 && b.h > 0 && b.w <= 32 && b.h <= 32 &&
        el.matches('[alt=""],[aria-hidden=true]') && !el.matches('[aria-label],[title]')) continue;
    if (picture) return null;
    picture = el;
  }
  return picture;
}

/** A caption above a row of discount links belongs to the entire row.
 * Only retain this boundary when every tile is a single off-site offer
 * and the caption and row account for the whole unit. A logo is not an offer. */
function discountRow(unit: Element, label: Element): boolean {
  if (unit.childElementCount !== 2 || unit.firstElementChild !== label || !layoutOnly(unit) ||
      label.childElementCount || !/^advertisement$/i.test(label.textContent?.trim() ?? '')) return false;
  const row = unit.lastElementChild!;
  if (!layoutOnly(row) || row.childElementCount < 3) return false;
  let host = '';
  for (const tile of row.children) {
    if (!layoutOnly(tile) || tile.childElementCount !== 1) return false;
    const link = tile.firstElementChild!;
    if (!(link instanceof HTMLAnchorElement) || !link.matches('a[href]') || link.shadowRoot ||
        link.childElementCount !== 2 || !link.firstElementChild?.matches('img') ||
        !link.lastElementChild?.matches('p,span') || link.lastElementChild.childElementCount ||
        link.querySelector('[role],[tabindex],[aria-live],[onclick],[contenteditable]') ||
        link.lastElementChild.shadowRoot || !shown(link) ||
        !/\b\d{1,2}\s*%\s+off\b/i.test(link.textContent ?? '')) return false;
    if (!host) host = link.hostname;
    if (!isOffsite(host) || link.hostname !== host || !/^https?:$/.test(link.protocol)) return false;
  }
  return true;
}

// A publisher can reserve a space under a disclosure before inserting any
// creative. The same card can include a second service with short links or
// no links at all. Identify the empty branch by its structure, without
// relying on the words or length of the neighbouring service.
function reservedSpace(unit: Element, label: Element): Element | null {
  if (!unit.contains(label)) return null;
  let line: Element | null = label;
  for (let n = 0; line && line !== unit && n < 5; n++, line = line.parentElement) {
    const space: Element | null = line.nextElementSibling;
    if (!space?.matches('div,aside,section,span') || space.shadowRoot || space.childElementCount ||
        space.textContent?.trim() || space.matches(INTERACTIVE) || !hasAdName(space, line.parentElement)) continue;
    const b = box(space);
    if (b.w >= 120 && b.h >= 50) return space;
  }
  return null;
}

export function reservedSlotAndSite(unit: Element, label: Element): boolean {
  const space = reservedSpace(unit, label);
  return !!space && siteBeside(unit, [space], label);
}

/** Restrict a placement to its own slot, leaving any neighbouring site content. */
export function advertPart(unit: Element, label: Element): Element {
  // After two neighbours disappear the last card can look like a whole
  // row. Retain the original local boundary across that geometry change.
  const tile = label.parentElement;
  if (tile && tile.parentElement === unit && tile.firstElementChild === label &&
      unit.childElementCount >= 3 && unit.childElementCount <= 32 &&
      tile.querySelector('a[href]') && !unit.querySelector('iframe,input,select,button,form,video') &&
      [...unit.children].some(other => other !== tile && other.tagName === tile.tagName &&
        other.matches('[data-winnow="hide"],[data-winnow="hold"]') && other.querySelector('a[href]') &&
        other.firstElementChild?.textContent?.trim() === label.textContent?.trim())) {
    unit = tile;
  }
  const frames = [...unit.querySelectorAll('iframe')].filter((f) => box(f).w * box(f).h >= 2500 && shown(f));
  if (!frames.length) {
    // A standalone disclosure followed by a linked banner, with unrelated
    // controls or a local story in the same parent. Leave the controls alone.
    // Find the image independently of caption markup. It is unsafe to
    // include a neighbour just because the label uses emphasis or a line break.
    if (unit === label || !unit.contains(label)) return unit;
    // An extra icon in the same link must never cause us to fall back
    // to the whole section. Prefer the directly captioned destination.
    const images = unit.querySelectorAll('a[href] img');
    if (!images.length) {
      const space = reservedSpace(unit, label);
      if (space && space.parentElement !== unit && siteBeside(unit, [space.parentElement!]))
        return space.parentElement!;
      return unit;
    }
    if (images.length >= 3 && discountRow(unit, label)) return unit;
    if (images.length >= 3) {
      const logos = captionedLogos(unit, label);
      if (logos !== undefined) return logos ?? unit;
    }
    const direct = images.length > 1 ? linkAfterCaption(label) : null;
    const a = direct ?? images[0]!.closest('a')!;
    if (a === unit || !unit.contains(a) || a.contains(label) || !isOffsite(hostOfUrl(a.getAttribute('href')))) return unit;
    const boxes = [...images].filter(i => a.contains(i)).map(box);
    // A small thumbnail may sit beside a separate publisher tile. Size
    // cannot give the caption ownership of that tile. Only narrow to an
    // adjacent outbound link and let it pass the ordinary placement checks.
    const small = !boxes.some(b => b.w >= 150 && b.h >= 50);
    if (small) {
      if ((direct ?? linkAfterCaption(label)) !== a) return unit;
      if (![...unit.querySelectorAll('a[href]')].some(other => other !== a && siteControl(other))) return unit;
    }
    if (shopCardAround(label)) return unit;
    const caption = adjacentCaption(a);
    const attached = !!caption?.contains(label);
    // An unfamiliar or interactive wrapper can break caption adjacency.
    // Keep neighbouring copy outside a standalone linked picture even
    // when that prevents the gate accepting the picture as an advert.
    const isolated = attached || boxes.some(b => widePicture(b) || isAdShaped(b)) ||
      (images.length === 1 && /^advertisement$/i.test(label.textContent?.trim() ?? '') && !!bannerPicture(a));
    // Keep the candidate at the link, where a nested widget disqualifies
    // it as a standalone picture. Discarding the candidate altogether
    // would allow the surrounding off-site region to absorb the widget.
    if (isolated && (a.shadowRoot || a.querySelector(INTERACTIVE))) return a;
    if (!isolated && [...images].some(i => !a.contains(i))) return unit;
    // A control outside the linked image belongs to the page by default.
    // Keep clearly identified ad controls with the ad. Empty siblings may
    // acquire a shadow root without any observable change to their parent.
    const beside = siteBeside(unit, [a], label);
    if (isolated && beside) return a;
    // A complete banner can be the only child of several empty wrappers.
    // Keep its decision on the banner itself. Collapse the spare space as
    // a group so a later article can reclaim it without exposing the ad.
    const banner = a.parentElement;
    if (attached && banner && banner !== unit && unit.contains(banner) &&
        banner.textContent?.trim() === caption?.textContent?.trim() &&
        unit.textContent?.trim() === banner.textContent?.trim() &&
        !unit.querySelector('button, [role=button], input, select, video, object, embed') &&
        unit.querySelectorAll('a[href]').length === 1) return banner;
    if (!beside) return unit;
    for (const e of unit.querySelectorAll('*')) {
      if (e === label || e.contains(a) || a.contains(e) || label.contains(e)) continue;
      if (siteControl(e)) return a;
    }
    return unit;
  }
  if (frames.some((f) => f.contains(label) || (!slotFrame(f) && classifyEmbed(f.getAttribute('title') || f.getAttribute('aria-label') || '')))) return unit;
  if (!siteBeside(unit, frames, label)) return unit;
  let best: Element = frames[0]!;
  for (let e = frames[0]!.parentElement; e && e !== unit; e = e.parentElement) {
    if (siteBeside(e, frames, label)) break;
    best = e;
  }
  return best;
}

function inertBreak(el: Element): boolean {
  return el.matches('br,wbr,hr') && !el.matches('[role],[tabindex],[onclick],[aria-label],[aria-labelledby],[aria-controls]') && !el.shadowRoot;
}

// An image may sit behind a layout wrapper or spacer. Bound both
// directions to the same path, excluding semantic or interactive nodes.
// Do not infer ownership from a bare chain across intervening text.
function layoutOnly(el: Element): boolean {
  return el.matches('div,span,figure') && el.childNodes.length <= 12 && !el.shadowRoot &&
    !el.matches('[role],[tabindex],[onclick],[aria-label],[aria-live],[aria-labelledby],[aria-controls],[contenteditable]') &&
    ![...el.childNodes].some(n => n instanceof Text && n.data.trim());
}

function captionGap(e: Element): boolean {
  return inertBreak(e) || (!e.childElementCount && !e.matches('figure') && layoutOnly(e));
}

// Walk the same branch in both directions. A figure may hold a linked
// picture and a separate byline or action below it. Only the first
// meaningful child can belong to the disclosure above the figure.
const CAPTION_DEPTH = 8;
function besideCaption(node: Node | null, direction: 'previousSibling' | 'nextSibling'): Node | null {
  let gaps = 0;
  for (let i = 0; node && i < 16; i++, node = node[direction]) {
    if (node instanceof Comment || (node instanceof Text && !node.data.trim())) continue;
    if (node instanceof Element && gaps < 4 && captionGap(node)) {
      gaps++;
      continue;
    }
    break;
  }
  return node;
}

/** The same boundary for rechecking a slot when a neighbour arrives. */
export function linkAfterCaption(caption: Element): Element | null {
  let link = besideCaption(caption.nextSibling, 'nextSibling');
  for (let i = 0; link instanceof Element && i < CAPTION_DEPTH && layoutOnly(link); i++) {
    link = besideCaption(link.firstChild, 'nextSibling');
  }
  return link instanceof Element && link.matches('a[href]') && adjacentCaption(link) === caption ? link : null;
}

/** A plain disclosure immediately before a hidden creative, when the rest
 * of their parent must stay. Never group a link, button or section title. */
export function adjacentCaption(el: Element): Element | null {
  let current = el;
  const picture = el.matches('a[href]') && !!el.querySelector('img');
  let prev = picture ? besideCaption(current.previousSibling, 'previousSibling') : current.previousElementSibling;
  for (let i = 0; picture && !prev && i < CAPTION_DEPTH; i++) {
    const parent = current.parentElement;
    if (!parent || !layoutOnly(parent)) break;
    current = parent;
    prev = besideCaption(current.previousSibling, 'previousSibling');
  }
  for (let i = 0; !picture && prev instanceof Element && i < 4 && inertBreak(prev); i++) {
    if (prev.matches('hr')) return null;
    prev = prev.previousElementSibling;
  }
  if (!(prev instanceof Element) || !prev.matches('small, span, div, p, strong, b, em, i') ||
      prev.matches('[role], [tabindex], [onclick], [for]') || prev.shadowRoot) return null;
  // Only inert inline formatting can join the caption. Never group the
  // surrounding controls or unrelated text with the hidden picture.
  let count = 0;
  for (const child of prev.querySelectorAll('*')) {
    if (++count > 20 || child.shadowRoot || !child.matches('span, small, strong, em, b, i, br, wbr') ||
        child.matches('[role], [tabindex], [onclick]')) return null;
  }
  const t = (prev.textContent ?? '').trim();
  const match = classifyLabel(t);
  if (match?.strength !== 'strong' || match.text !== t.toLowerCase()) return null;
  return prev;
}
