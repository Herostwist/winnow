/**
 * Does a disclosure word mark a placement? (round 5, reviewer 3's B1)
 *
 * The words "Ad", "Sponsored", "Promoted", "Advertisement", "Anzeige" and "広告" are also
 * ordinary content: an encyclopedia's "Anno Domini (AD)", a dictionary headword, a rate card's
 * "Sponsored post £450" row, an API reference row named `sponsored`, a forum user ranked
 * "Promoted", a person whose initials are "AD", a tennis score "AD". A word counts as a
 * disclosure only when
 *
 *   1. nothing about where it sits says it is content (`labelVeto`): not in a table cell or
 *      row, code, a definition or a quotation; not part of a heading longer than the word; not
 *      inside running prose; not avatar-style initials; not a link to a page of the site (a
 *      topic kicker); not a control (a settings row, a button); AND
 *   2. the unit carries evidence of a placement (`labelPlacement`):
 *        frame     an embedded frame (an ad slot's creative);
 *        slot      the unit or the label's block is named like an ad slot (dom.ts
 *                  AD_NAME_TOKENS), or it is an empty slot (a caption over nothing);
 *        offsite   it links to another site, or through a click redirect (a same-site link
 *                  whose query carries the real destination, or whose path is a click
 *                  endpoint), for at least half of its links;
 *        repeated  it is one of several look-alike items and the others carry no such word
 *                  (a sponsored product among products, a "Promoted" post among posts), and
 *                  the word is not a field the others fill with other words (a topic kicker,
 *                  a forum rank, a status chip: "Ads" where the other stories say "Agencies").
 *
 * "repeated" is the weakest kind: such a unit links only to the site, so the policy keeps its
 * never-hide rules (F8–F13) in force for it (policy.ts `ownsDisclosure`, `strongPlacement`).
 * Structure only: no site names, no selectors.
 */
import { box, disclosureName, hasAdName, isOffsite, kickerDisclosure, linkHost, ownText, shown } from './dom.ts';
import { checkoutStripBadge, absentCheckoutBadge, productLinkBadge, sponsorshipAppeal } from './shop.ts';
import { captionedLogos } from './logos.ts';
import type { Placement } from '../shared/types.ts';
import { AD_INFO_ARIA, AD_INFO_NAME, classifyLabel, onlyReadOn } from '../shared/labels.ts';

const CELL = 'td, th, tr, [role=cell], [role=gridcell], [role=rowheader], [role=columnheader], [role=row]';
const CONTENT = 'code, pre, kbd, samp, var, dfn, abbr, dd, dt, blockquote, cite, q';
const HEAD = 'h1, h2, h3, h4, h5, h6, [role=heading]';
// Form and menu controls. Not buttons: a disclosure is often a button that opens "Why am I
// seeing this ad?" (a shop's "Sponsored ⓘ", a feed's "Sponsored ·"); discovery already
// keeps ordinary button text out (dom.ts isControlText).
const CONTROL = 'label, select, option, [role=switch], [role=checkbox], [role=menuitem], [role=menuitemcheckbox], [role=tab], [role=option]';
const BLOCKISH = new Set(['block', 'flex', 'grid', 'list-item', 'table', 'table-cell', 'flow-root', 'inline-block', 'inline-flex', 'inline-grid']);
const PROSE_PARENTS = new Set(['P', 'DD', 'BLOCKQUOTE', 'FIGCAPTION', 'TD', 'TH']);

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g;
/** Text length, with ideographic characters counted three times (one says what three Latin letters do). */
const weight = (s: string) => s.length + 2 * (s.match(CJK) ?? []).length;
const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const textOf = (el: Element) => norm(el instanceof HTMLElement ? el.innerText : el.textContent);

/** Why the word at `label` is content, not a disclosure; null when nothing says so. */
export function labelVeto(label: Element, unit: Element, text: string): string | null {
  if (label.closest(CELL) || unit.closest('tr, table, [role=row], [role=table], [role=grid]')) return 'table cell or row';
  if (label.closest(CONTENT)) return 'code, definition or quotation';
  const h = label.closest(HEAD);
  // A heading longer than the word titles content ("Sponsored expeditions"). A separate chip
  // inside a rail's heading ("From our partners  [Sponsored links]") still discloses, when the
  // rail's links leave the site.
  if (h && textOf(h).length > norm(text).length + 2 && !(label !== h && offsiteShare(unit) >= 0.5)) return 'part of a heading';
  // A heading that is the whole unit (with at most an "[edit]" link): a section title.
  if (h && textOf(unit).length <= textOf(h).length + 12 && !unit.querySelector('iframe, img, video')) return 'a section title';
  // A headword or section title over a long text (a dictionary entry "sponsored", a help
  // page's "Sponsored Products placements"): it titles content.
  // A block of its own that says more than the word ("Sponsored Products placements" over a
  // help section) is a title the same way.
  const title = h ?? (BLOCK_TITLE.test(label.tagName) && (textOf(label).match(/\p{L}+/gu)?.length ?? 0) >= 3 ? label : null);
  if (title && !unit.querySelector('iframe') && textOf(unit).length - textOf(title).length >= 200 && (longParagraph(unit) || plainText(unit) >= 300)) return 'a title over text';
  // The word starts a phrase that runs on in plain text ("<mark>Sponsored</mark> Research: Effect
  // of Tin…", a search highlight): content. A badge is followed by an element or a separator.
  if (runsOn(label) || endsPhrase(label)) return 'part of a phrase';
  if (sponsorWall(unit, text)) return 'a list of sponsors';
  if (captionedLogos(unit, label) === null) return 'a separate directory of logos';
  if (label.closest(CONTROL)) return 'part of a control';
  // A link that goes somewhere (not "#", not a script, not a button dressed as a link: shops
  // and feeds make the disclosure a link that opens "Why am I seeing this ad?").
  const a = label.closest('a[href]');
  const goes = a && pageLink(a);
  // Round 7: except a card's kicker that says the word instead of a section name and goes to an
  // ordinary section ("SPONSORED" → /travel), not to a page about sponsorship (dom.ts), and an
  // ad network's disclosure link that names itself ("Sponsored: learn about this
  // recommendation") although it leads to the network's page.
  const kicker = (!!a && kickerDisclosure(a, text)) || (!!a && disclosureName(a, text));
  // A separate same-site text link beside the cart can point to a
  // glossary or section. It doesn't label the product above the button.
  if (a && goes && !leavesSite(a) && unit !== a && !a.contains(unit) &&
      textOf(a).toLowerCase() === norm(text).toLowerCase() && !AD_INFO.test(a.getAttribute('href') ?? '') &&
      unit.querySelector('button, [role=button]') &&
      [...unit.querySelectorAll('a[href]')].some(x => x !== a && x.querySelector('img') && !leavesSite(x)))
    return 'a separate link beside a product';
  if (a && goes && !leavesSite(a) && !AD_INFO.test(a.getAttribute('href') ?? '') && !kicker &&
      !productLinkBadge(unit, label, a)) return 'a link to a page of the site';
  // The word is the name of a link to another site ("English Wikipedia has an article on: ad"):
  // a reference, not a caption. Ad-information links ("Ad", "Why this ad?") are the exception.
  // A label that is its own element inside a larger link (a whole ad card is one link) counts.
  // The same when the word is part of the link's own text ("Etymology online: ad").
  if (a && goes && !kicker && (textOf(a).length <= norm(text).length + 3 || textOf(a) === textOf(label)) && !AD_INFO.test(a.getAttribute('href') ?? '')) return 'part of a link’s text';
  // …or the word ends a link's title ("<a>Encyclopedia article about <em>advertisement</em></a>").
  if (a && goes && wordsBefore(a, label) >= 3 && !linkedByline(a, label, unit) && !AD_INFO.test(a.getAttribute('href') ?? '')) return 'part of a link’s text';
  // …or the word is a link inside the label's line ("<li><a>Advertisement</a> at the Archive</li>").
  for (const x of [...label.querySelectorAll('a[href]')].slice(0, 6)) {
    if (pageLink(x) && !AD_INFO.test(x.getAttribute('href') ?? '') && classifyLabel(textOf(x))) return 'part of a link’s text';
  }
  if (initials(label)) return 'initials';
  if (userCard(label)) return 'a user rank or status';
  if (overMedia(label)) return 'part of a player’s own interface';
  const prose = inProse(label, text);
  if (prose) return prose;
  return null;
}

/** A linked headline followed by a separate "Brand | Sponsored" source line.
 * The thumbnail and headline must lead to the same external destination. */
function linkedByline(link: Element, label: Element, unit: Element): boolean {
  if (!leavesSite(link) || !unit.contains(link) || label.closest(HEAD)) return false;
  const source = /^[^|·•]{1,50}\s*[|·•]\s*(?:sponsored|promoted|advertisement)$/i;
  const line = source.test(textOf(label)) ? label : label.parentElement;
  if (!line || line === link || !link.contains(line) || !source.test(textOf(line))) return false;
  if (textOf(link).length <= textOf(line).length + 6 || !textOf(link).endsWith(textOf(line))) return false;
  const picture = unit.querySelector('a[href] img')?.closest('a');
  return !!picture && picture.getAttribute('href') === link.getAttribute('href');
}

const AD_INFO = /adchoices|ad_?info|about[-_/]?ads|why[-_]?this|ads?[-_/]?settings|adsettings|privacy|optout|opt-out|feedback|aboutads|\/ads\/(?:about|preferences)|#$/i;

/** A paragraph-like block with 80+ characters of text. */
/**
 * "Sponsored by:" over a row of three or more logos of different organisations, with no other
 * words: a project thanking its sponsors (eslint.org), not an ad. An ad names one advertiser.
 */
function sponsorWall(unit: Element, text: string): boolean {
  if (!/\b(by|von|par|da|de)\b/i.test(text)) return false;
  const hosts = new Set<string>();
  let logos = 0;
  for (const img of [...unit.querySelectorAll('img, svg')].slice(0, 60)) {
    logos++;
    const a = img.closest('a[href]');
    if (a) hosts.add(linkHost(a.getAttribute('href')));
    else hosts.add(img.getAttribute('alt') ?? String(logos));
  }
  if (logos < 3 || hosts.size < 3) return false;
  const words = norm(unit.textContent).replace(/[:.…]/g, ' ').split(' ').filter((w) => /\p{L}{2,}/u.test(w));
  return words.length <= norm(text).split(' ').length + 3;
}

const BLOCK_TITLE = /^(P|DIV|SPAN|STRONG|B)$/;
const BY = /^(by|von|par|via|from|de|di|da|door|av|por|tarafından)\b/i;

/** Text of `unit` outside links: what a reader reads rather than clicks. */
function plainText(unit: Element): number {
  let n = norm(unit.textContent).length;
  for (const a of [...unit.querySelectorAll('a[href]')].slice(0, 200)) n -= norm(a.textContent).length;
  return n;
}

/**
 * Words right before `label` on its own line inside link `a`: the text and inline elements
 * just before it (up to a block, a break or a separator), climbing out of inline wrappers up
 * to the link. A badge after "Acme · " or under a title block stands apart.
 */
function wordsBefore(a: Element, label: Element): number {
  let before = '';
  for (let e: Element = label; e !== a && e.parentElement; e = e.parentElement) {
    for (let n = e.previousSibling; n; n = n.previousSibling) {
      if (n.nodeType === Node.ELEMENT_NODE && !INLINE.test((n as Element).tagName)) return count(before);
      before = (n.textContent ?? '') + before;
      if (/[·|•—–:\n]/.test(before)) return count(before);
    }
    if (!INLINE.test(e.parentElement.tagName) && e.parentElement !== a) break;
  }
  return count(before);
  function count(t: string): number {
    const run = t.split(/[·|•—–:\n]/).pop() ?? '';
    return (run.match(/\p{L}{2,}/gu) ?? []).length;
  }
}
const INLINE = /^(A|SPAN|EM|I|B|STRONG|MARK|SMALL|U|ABBR|CITE|Q|SUB|SUP|TIME|FONT)$/;

/**
 * The word ends a phrase begun in plain text just before it, across a line break ("Library
 * resources about <br> <b>Advertising</b>"): the text before ends in a lower-case word.
 */
function endsPhrase(label: Element): boolean {
  let n = label.previousSibling;
  while (n && ((n.nodeType === Node.TEXT_NODE && !(n.textContent ?? '').trim()) || (n as Element).tagName === 'BR')) n = n.previousSibling;
  // Plain text only: a badge after a product title link ("…see it in action</a> Sponsored")
  // follows an element, and stands apart.
  if (!n || n.nodeType !== Node.TEXT_NODE) return false;
  return /(^|\s)\p{Ll}{2,}\s*$/u.test(n.textContent ?? '');
}

/** The label's next node is plain text that continues it as words ("Sponsored Research: …"). */
function runsOn(label: Element): boolean {
  const n = label.nextSibling;
  if (!n || n.nodeType !== Node.TEXT_NODE) return false;
  const t = n.textContent ?? '';
  const m = /^ ?([\p{L}][\p{L}\p{N}'’-]*)/u.exec(t);
  // After a dash, a long run of plain words is still a phrase ("Promoted -- Stoke City,
  // Middlesbrough, West Brom (play-offs) …", a quotation); a badge's own line is short.
  if (!m) return /^\s*(--?|—|–)\s*\p{L}/u.test(t) && (t.match(/\p{L}{2,}/gu) ?? []).length >= 5;
  if (norm(t).length < 15) return false;
  // "Sponsored by Acme Corp" is a disclosure; "ADVERTISEMENT BY THE AUTHORESS, TO NORTHANGER
  // ABBEY" (a chapter title) runs on past a comma.
  if (BY.test(m[1]) && !/,\s*\p{L}/u.test(t) && norm(t).split(' ').length <= 6) return false;
  return norm(t).split(' ').length >= 3;
}

function longParagraph(unit: Element): boolean {
  for (const p of unit.querySelectorAll('p, dd, li, blockquote')) if (textOf(p).length >= 80) return true;
  return false;
}

const DECLARED_TOKEN = /^(?:sponsored|advert|advertisement|advertorial|anzeige|werbung|promoted|publicidad|publicidade|pubblicita|reklama|annonce|paidpost)$/;

/**
 * The page declares the unit an ad in its markup, not just in a visible word: an accessible
 * name that opens with a disclosure ("Anzeige: Die neue Serie…"), or a data attribute whose
 * value names it ("m-sponsored", "advertorial").
 */
function declaredAd(unit: Element, label: Element | null = null): boolean {
  if (label && adInfoBeside(unit, label)) return true;
  const els: Element[] = [unit];
  if (unit.firstElementChild) els.push(unit.firstElementChild);
  for (let p = unit.parentElement, i = 0; p && i < 2; p = p.parentElement, i++) els.push(p);
  for (const e of els) {
    for (const name of ['aria-label', 'title']) {
      const v = e.getAttribute(name);
      if (!v) continue;
      const m = /^\s*([^:·|–—]{2,30}?)\s*[:·|–—]/.exec(v);
      if (m && classifyLabel(m[1]!)?.strength === 'strong') return true;
    }
    for (const at of e.attributes) {
      if (!at.name.startsWith('data-') || at.value.length > 60) continue;
      for (const t of at.value.toLowerCase().split(/[^a-z]+/)) if (DECLARED_TOKEN.test(t)) return true;
    }
  }
  return false;
}

/**
 * Round 7: an ad-information control beside the label ("About our ads", "Why this ad?",
 * AdChoices): the "why am I seeing this" affordance search engines and ad networks put next to
 * their disclosure. Looked for within the label's three nearest containers inside the unit,
 * by its accessible name or text, never by class names.
 */
export function adInfoBeside(unit: Element, label: Element): boolean {
  for (const v of [label.getAttribute('aria-label'), label.getAttribute('title')]) if (v && v.length < 120 && AD_INFO_ARIA.test(v)) return true;
  // The label's own control names itself as the disclosure ("Sponsored: learn about this
  // recommendation (opens dialog)").
  const ctl = label.closest('a[href], button, [role=button]');
  if (ctl && unit.contains(ctl) && disclosureName(ctl, textOf(label))) return true;
  const near = ancestorsWithin(label, unit, 3);
  const box = near[near.length - 1] ?? label.parentElement;
  if (!box || !unit.contains(box)) return false;
  const els = box.querySelectorAll('[alt], [title], [aria-label], a, button, [role=button]');
  for (let i = 0; i < els.length && i < 30; i++) {
    const e = els[i]!;
    for (const v of [e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('alt'), e.matches('a, button, [role=button]') ? e.textContent : null]) {
      if (v && v.length < 60 && AD_INFO_NAME.test(v.trim())) return true;
    }
    for (const v of [e.getAttribute('aria-label'), e.getAttribute('title')]) if (v && v.length < 120 && AD_INFO_ARIA.test(v)) return true;
  }
  return false;
}

/** A link to a page (http(s), not "#…" on this page, not `javascript:`, not role=button). */
function pageLink(a: Element): boolean {
  if (a.getAttribute('role') === 'button') return false;
  const href = (a.getAttribute('href') ?? '').trim();
  if (!href || href.startsWith('#') || /^javascript:/i.test(href)) return false;
  try {
    const u = new URL(href, location.href);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    return !(u.origin === location.origin && u.pathname === location.pathname && u.search === location.search);
  } catch {
    return false;
  }
}

/** The share of the unit's links that leave the site (0 when it has none). */
function offsiteShare(unit: Element): number {
  const anchors = unit.matches('a[href]') ? [unit] : [...unit.querySelectorAll('a[href]')].slice(0, 40);
  if (!anchors.length) return 0;
  let away = 0;
  for (const x of anchors) if (leavesSite(x)) away++;
  return away / anchors.length;
}

// A sales action can be a button with no link. Read its printed name
// independently of its accessible name. A generic bookmark is the site's
// unless the button names this exact listing.
const SALES_ACTION = /^(?:(?:see|view|get|claim|redeem) (?:the )?(?:offer|deal)|(?:shop|buy|order|book|reserve) now)$/i;
const OFFER_LABEL = /^(?:ad|advertisement|sponsored|paid promotion|sponsored listing)$/i;
const APPEAL = /\b(?:fundrais\w*|donat\w*|charit\w*|pledge\w*|adopt\w*|sponsorship|sponsors?|donors?|benefit of|proceeds|classifieds?|status)\b/i;
const STATUS = /^(?:available|pending|reserved|claimed|unclaimed|unsponsored|not yet sponsored|awaiting\b.*|sold(?: out)?)$/i;
// A final period can abbreviate the legal form of a business. Do not
// strip sentence punctuation from the rest of the byline or the offer.
const COMPANY = / (?:Ltd|Limited|Inc|Incorporated|LLC|LLP|PLC|Corp|Corporation|Co|Company|GmbH)\.?$/i;

function salesClaim(line: string): boolean {
  // One merchant and one short offer. A quoted price, a date, or prose
  // mentioning a sale somewhere in the middle of a sentence won't do.
  const parts = /^(.{3,40}?)\s*[·•|–—:]\s*(.{4,64})$/u.exec(line);
  if (!parts) return false;
  const [, byline, claim] = parts;
  const business = COMPANY.test(byline);
  const merchant = business ? byline.replace(/\.$/, '') : byline;
  if (!/^\p{Lu}[\p{L}\d’'-]+(?: (?:& )?\p{Lu}[\p{L}\d’'-]+){0,3}$/u.test(merchant) ||
      !/\p{Lu}.*\p{Lu}/u.test(merchant)) return false;
  if (/^(?:(?:get )?[1-9]\d?% off|save (?:[£€$]\d+|[1-9]\d?%) on)(?: [\p{L}\d’'-]+){1,7}[!.]?$/iu.test(claim)) return true;
  // Booking alone can be a free public service. Require an explicit
  // business name when there is no monetary claim.
  return business &&
    !/\b(?:free|complimentary|volunteer)\b/i.test(claim) &&
    /^(?:book|reserve|order|buy) (?:an?|your|our|the)(?: [\p{L}\d’'-]+){1,7}[!.]?$/iu.test(claim);
}

function ownedAction(control: Element, title: string, bookmark: boolean): boolean {
  if (control instanceof HTMLAnchorElement) {
    if (bookmark || !pageLink(control) || !isOffsite(control.hostname)) return false;
  } else if (!(control instanceof HTMLButtonElement) || control.form || control.type === 'reset') return false;
  const printed = textOf(control).toLowerCase();
  const name = norm(control.getAttribute('aria-label')).toLowerCase();
  if (!name && control.hasAttribute('aria-label')) return false;
  if (bookmark) return /^(?:save|bookmark)$/.test(printed) && name === printed + ' ' + title;
  return SALES_ACTION.test(printed) && (!name || name === printed || name === printed + ' for ' + title);
}

/** Only a short, closed text card can supply this evidence. Check the
 * complete boundary even for cards found independently by a link or slot
 * name. A separate action or line of copy must survive those routes too. */
export function actionCard(unit: Element, label: Element): 'offer' | 'mixed' | null {
  const heading = label.nextElementSibling;
  if (unit.firstElementChild !== label || !heading?.matches(HEAD) ||
      !OFFER_LABEL.test(norm(label.textContent)) || !unit.matches('article,li,div,section') ||
      unit.querySelector('img,picture,iframe,video,canvas') ||
      (!unit.querySelector('button') && !SALES_ACTION.test(norm(unit.querySelector('a')?.textContent)))) return null;
  const copy = heading.nextElementSibling;
  const list = unit.parentElement;
  if (!copy?.matches('p,div,span') || !list || list.childElementCount > 48 ||
      !label.matches('small,span,div,strong,b') || unit.childElementCount > 5 || ownText(unit).trim() ||
      unit.closest('form,nav,header,footer,dialog,a,button,[contenteditable],[inert],[aria-hidden=true]')) return 'mixed';
  const b = box(unit);
  const mark = box(label);
  if (b.w < 100 || b.h < 40 || b.w * b.h < 12000 || mark.h > 30 ||
      mark.y < b.y - 1 || mark.y + mark.h / 2 > b.y + b.h * 0.3) return 'mixed';
  const title = norm(heading.textContent).toLowerCase();
  const claim = norm(copy.textContent);
  if (!/^[\p{L}\d’'& -]{3,60}$/u.test(title) || !salesClaim(claim) || APPEAL.test(title + ' ' + claim)) return 'mixed';
  const controls = [...unit.children].slice(3);
  const group = controls.length === 1 && controls[0]!.matches('div,span') ? controls[0] : null;
  if (group && (ownText(group).trim() || group.childElementCount > 2)) return 'mixed';
  const actions = group ? [...group.children] : controls;
  if (!actions.length || actions.some((c, i) => !ownedAction(c, title, i === 1))) return 'mixed';
  for (const node of [unit, label, heading, copy, ...controls, ...(group ? actions : [])]) {
    if ((node !== unit && node !== group && node.childElementCount) || node.shadowRoot ||
        node.matches('[role],[aria-live],[aria-hidden],[aria-labelledby],[aria-describedby],[aria-controls],[aria-expanded],[aria-haspopup],[tabindex],[contenteditable],[title],[form],[formaction],[popovertarget],[commandfor],:disabled') ||
        (!actions.includes(node) && node.matches('[aria-label],[onclick]')) || !shown(node)) return 'mixed';
    const style = getComputedStyle(node);
    const rect = box(node);
    if (parseFloat(style.fontSize) < 8 || Number(style.opacity) < 0.5 || style.clipPath !== 'none' ||
        style.clip !== 'auto' || rect.h < 6 || rect.w < 6 || rect.x < b.x - 1 || rect.y < b.y - 1 ||
        rect.x + rect.w > b.x + b.w + 1 || rect.y + rect.h > b.y + b.h + 1) return 'mixed';
    for (const pseudo of ['::before', '::after']) {
      if (!/^(?:none|normal|"")$/.test(getComputedStyle(node, pseudo).content)) return 'mixed';
    }
  }
  return ordinaryNeighbours(unit, list) ? 'offer' : 'mixed';
}

// Even differently styled badges can be values of the same status
// field. Compare by position, ignoring CSS and including collapsed peers.
export function ordinaryNeighbours(unit: Element, list: Element): boolean {
  if (sponsorshipAppeal(unit)) return false;
  for (const intro of [list.firstElementChild, list.previousElementSibling, list.previousElementSibling?.previousElementSibling]) {
    if (intro?.matches('h1,h2,h3,h4,p,header,[role=heading]') && APPEAL.test((intro.textContent ?? '').slice(0, 250))) return false;
  }
  const alternatives = new Set<string>();
  let ordinary = 0;
  for (const peer of list.children) {
    if (peer === unit || peer.tagName !== unit.tagName) continue;
    const first = peer.firstElementChild;
    if (!first) continue;
    if (!first.matches(HEAD)) {
      if (!first.nextElementSibling?.matches(HEAD)) continue;
      const word = norm(first.textContent).toLowerCase();
      if (OFFER_LABEL.test(word)) continue;
      if (word) alternatives.add(word);
      if (alternatives.size > 1 || APPEAL.test(word) || STATUS.test(word) || first.matches('[role=status],[aria-live]')) return false;
    }
    for (const c of peer.querySelectorAll('button,a,[role=button]')) {
      const text = norm(c.textContent);
      if (SALES_ACTION.test(text) || APPEAL.test(text) || APPEAL.test(c.getAttribute('aria-label') ?? '')) return false;
    }
    if (shown(peer)) ordinary++;
  }
  return ordinary >= 2;
}

/** The kind of placement evidence the unit carries, or null. */
export function labelPlacement(unit: Element, label: Element | null, offer = false): Placement | null {
  if (unit.matches('iframe') || unit.querySelector('iframe')) return 'frame';
  // A heading's id names its own text ("Sponsored_videos" on Wikipedia), not a slot.
  const named = [unit, unit.firstElementChild, ...(label ? ancestorsWithin(label, unit, 4) : [])].filter((e) => !e?.matches(HEAD));
  if (hasAdName(...named)) return 'slot';
  if (emptySlot(unit, label)) return 'slot';
  if (declaredAd(unit, label)) return 'slot';
  if (offsiteShare(unit) >= 0.5) return 'offsite';
  if (label && (offer || checkoutStripBadge(unit, label))) return 'repeated';
  // Look-alike neighbours without the word count only when the word is not a field they fill
  // with other words (a topic kicker, a rank, a status).
  // The word must also open the item (a badge after a time or a byline is a field, not a
  // disclosure: "10:30 · Main hall  Sponsored" on a conference talk).
  if (repeatedWithout(unit, label) && !(label && (fieldValue(label, unit) || textBefore(unit, label) > 0))) return 'repeated';
  return null;
}

/** Does this link take the reader to another site, directly or through a click redirect? */
export function leavesSite(a: Element): boolean {
  const href = a.getAttribute('href');
  const host = linkHost(href);
  if (!host) return false;
  if (isOffsite(host)) return true;
  return clickRedirect(href ?? '');
}

const REDIRECT_PARAM = /^(?:url|u|adurl|dest|desturl|destination|redirect|redir|target|to|goto|link|r)$/i;
const CLICK_PATH = /\/(?:aclk|adclick|adclk|clk|click|clicks|clickserve|sspa|ck\/a|redirect|redir)(?:[/?]|$)/i;

function clickRedirect(href: string): boolean {
  try {
    const u = new URL(href, location.href);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    if (CLICK_PATH.test(u.pathname)) return true;
    for (const [k, v] of u.searchParams) {
      if (!REDIRECT_PARAM.test(k)) continue;
      if (/^https?:\/\//i.test(v) || /^\/[^/]/.test(v)) return true;
    }
  } catch {
    /* unparsable */
  }
  return false;
}

function ancestorsWithin(el: Element, unit: Element, n: number): Element[] {
  const out: Element[] = [];
  for (let p = el.parentElement; p && p !== unit && out.length < n; p = p.parentElement) out.push(p);
  return out;
}

const USER_STAT = /\b(?:posts|joined|member since|reputation|karma|messages|reactions|threads|points|rep)\b\s*:?\s*[\d.,]+\s*[kK]?\b|\b[\d.,]+\s*[kK]?\s+(?:posts|messages|reactions|followers)\b/i;

/** A rank or status chip in a user's card ("Promoted" next to "Posts: 2,004"). */
function userCard(label: Element): boolean {
  let e: Element | null = label.parentElement;
  for (let i = 0; e && i < 3; e = e.parentElement, i++) {
    const b = box(e);
    if (b.w > 360) break;
    const t = textOf(e);
    if (t.length > 200) break;
    if (USER_STAT.test(t)) return true;
  }
  return false;
}

const MEDIA = 'video, canvas, embed, object';

/**
 * The page's media surfaces (video, canvas, embed, object, also inside open shadow roots of
 * custom elements, and player elements with a closed shadow), found once and reused for 2 s:
 * every label on a page asks, and a page with thousands of labels must not walk the document
 * once per label.
 */
let mediaCache: { at: number; list: Element[] } | null = null;
function pageMedia(): Element[] {
  const now = performance.now();
  if (mediaCache && now - mediaCache.at < 2000) return mediaCache.list;
  const list: Element[] = [...document.querySelectorAll(MEDIA)];
  const walk = (root: Document | ShadowRoot, depth: number) => {
    // Custom elements only: their names have a hyphen.
    for (const el of root.querySelectorAll('*')) {
      if (!el.tagName.includes('-')) continue;
      const sr = (el as HTMLElement).shadowRoot;
      if (sr) {
        for (const m of sr.querySelectorAll(MEDIA)) list.push(m);
        if (depth < 2) walk(sr, depth + 1);
      } else if (/player|video/i.test(el.tagName)) list.push(el); // a closed-shadow player element
    }
  };
  walk(document, 0);
  // A frame the size and shape of a video picture is a player too (checker 5, M1: the site's
  // own untitled player frame, or one from its video host, with the ad bar drawn over it in
  // the page). Only its ad bar may go, never the frame. Also any frame that asks for
  // autoplay, encrypted media or full screen.
  for (const f of document.querySelectorAll('iframe')) {
    const b = f.getBoundingClientRect();
    const ratio = b.width / Math.max(1, b.height);
    const playerish = /autoplay|encrypted-media|fullscreen|picture-in-picture/i.test(f.getAttribute('allow') ?? '') || f.hasAttribute('allowfullscreen');
    if ((b.width >= 400 && ratio >= 1.5 && ratio <= 2.1) || (playerish && b.width >= 200 && b.height >= 112)) list.push(f);
  }
  mediaCache = { at: now, list };
  return list;
}

/** The word is drawn over a video, canvas or player element: the player's own ad interface. */
function overMedia(label: Element): boolean {
  // Only media near the label in the tree count (its own player, not one elsewhere on the page).
  let near: Element = label;
  for (let i = 0; i < 4 && near.parentElement && near.parentElement !== document.body; i++) near = near.parentElement;
  const media = pageMedia();
  if (!media.length) return false;
  const r = label.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (const m of media) {
    const host = (m.getRootNode() as ShadowRoot).host ?? m;
    if (!near.contains(host) && !near.contains(m)) continue;
    const b = m.getBoundingClientRect();
    if (b.width < 200 || b.height < 112) continue;
    if (cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom) return true;
  }
  return false;
}

/** "AD", "TO", "PW": two or three capital letters in a small square box (an avatar). */
function initials(label: Element): boolean {
  const raw = norm(label.textContent);
  if (!/^[A-ZÀ-Þ]{2,3}$/.test(raw)) return false;
  // An avatar links to a profile on the site; "AD" that links to another site (an ad network's
  // "what is this?" page) is that network's disclosure (round 7, tune).
  const a = label.closest('a[href]');
  if (a && leavesSite(a)) return false;
  for (let e: Element | null = label, i = 0; e && i < 3; e = e.parentElement, i++) {
    // The avatar is the box of the letters alone: a square thumbnail with an "AD" badge laid
    // over it (a native advert's picture) holds a picture or other text besides, and a badge
    // laid over a picture drawn as a background is positioned over a box several times its size
    // (round 7, tune: a recommendation grid's "AD" corner badges).
    if (norm(e.textContent) !== raw || e.querySelector('img, picture, video, svg image')) break;
    const b = box(e);
    const up = e.parentElement ? box(e.parentElement) : null;
    if (getComputedStyle(e).position === 'absolute' && up && up.w >= 3 * b.w && up.h >= 3 * b.h) break;
    if (b.w >= 12 && b.w <= 96 && b.h >= 12 && Math.abs(b.w - b.h) <= Math.max(b.w, b.h) * 0.25) return true;
  }
  return false;
}

/**
 * Running prose: the word sits inline in a run of text, with 40 or more other characters in
 * the same flow (text in nested blocks does not count: a feed post's header line "Brand
 * @handle · Promoted" is followed by the post's body in its own block), and either words come
 * before it or the block is a paragraph, definition, quotation, caption or cell.
 */
function inProse(label: Element, text: string): string | null {
  let b: Element | null = label;
  // The nearest block around the word (the word's own element when it is a block itself).
  // Walk the rendered tree: a slotted word sits in the shadow root's slot, not in the host's
  // light-DOM parent (a custom element is inline by default).
  while (b && !BLOCKISH.has(getComputedStyle(b).display)) b = flatParent(b);
  if (!b || b === label || !b.contains(label)) return null;
  if (weight(textOf(b)) - weight(text) < 40) return null;
  const flow = inlineFlow(b, label);
  if (flow.before + flow.after < 40) return null;
  if (flow.before > 0 || PROSE_PARENTS.has(b.tagName)) return 'inside running prose';
  return null;
}

/** Visible characters of `block`'s own inline flow before and after `label` (nested blocks and link text skipped). */
function inlineFlow(block: Element, label: Element): { before: number; after: number } {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let before = 0;
  let after = 0;
  const blockOf = new Map<Element, Element | null>();
  const nearestBlock = (e: Element): Element | null => {
    if (blockOf.has(e)) return blockOf.get(e)!;
    let x: Element | null = e;
    while (x && x !== block && !BLOCKISH.has(getComputedStyle(x).display)) x = x.parentElement;
    blockOf.set(e, x);
    return x;
  };
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const p = t.parentElement;
    if (!p || label.contains(t)) continue;
    const v = norm(t.nodeValue);
    if (!v) continue;
    // Ideographic scripts say in one character what Latin says in three.
    const n = weight(v);
    if (nearestBlock(p) !== block) continue;
    if (typeof p.checkVisibility === 'function' && !p.checkVisibility()) continue;
    if (label.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING) after += n;
    else if (!p.closest('a[href]')) before += n; // a link's title before a badge is not a sentence
    if (before + after >= 400) break;
  }
  return { before, after };
}

function flatParent(e: Element): Element | null {
  const slot = (e as HTMLElement).assignedSlot;
  if (slot) return slot;
  if (e.parentElement) return e.parentElement;
  const root = e.parentNode;
  return root instanceof ShadowRoot ? root.host : null;
}

/** Visible characters of `block` that come before `label` in document order. */
function textBefore(block: Element, label: Element): number {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let n = 0;
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (label.contains(t)) break;
    if (label.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING) break;
    const p = t.parentElement;
    if (p && typeof p.checkVisibility === 'function' && !p.checkVisibility()) continue;
    n += norm(t.nodeValue).length;
    if (n > 0) return n;
  }
  return n;
}

/** A caption over nothing: an empty slot box (no links, almost no other text). */
function emptySlot(unit: Element, label: Element | null): boolean {
  if (unit.querySelector('a[href], img, picture, video, canvas, svg')) return false;
  const b = box(unit);
  if (b.w < 120 || b.h < 50) return false;
  const all = textOf(unit);
  const own = label ? norm(label.textContent) : '';
  if (all.length - own.length <= 4) return true;
  // Round 9: the caption runs on ("Advertisement / Article continues below this ad").
  const at = own ? all.toLowerCase().indexOf(own.toLowerCase()) : -1;
  return at >= 0 && all.length < 160 && onlyReadOn(all.slice(0, at) + ' ' + all.slice(at + own.length));
}

// ------------------------------------------------------------------ repeated items

const sigOf = (e: Element) => `${e.tagName}|${typeof e.className === 'string' ? e.className.trim().split(/\s+/).sort().join(' ') : ''}`;
// Signatures and sibling groups are asked for once per label; on a list of thousands of items
// they are computed once per parent and reused for 500 ms.
let groupAt = 0;
let sigMemo = new WeakMap<Element, string>();
let groupMemo = new WeakMap<Element, Map<string, Element[]>>();
function fresh(): void {
  const now = performance.now();
  if (now - groupAt < 500) return;
  groupAt = now;
  sigMemo = new WeakMap();
  groupMemo = new WeakMap();
}
const sig = (e: Element) => {
  let v = sigMemo.get(e);
  if (v === undefined) sigMemo.set(e, (v = sigOf(e)));
  return v;
};
/** The children of `parent` with signature `s` (and some height). */
function group(parent: Element, s: string): Element[] {
  let m = groupMemo.get(parent);
  if (!m) {
    m = new Map();
    for (const c of parent.children) {
      const k = sig(c);
      let arr = m.get(k);
      if (!arr) m.set(k, (arr = []));
      arr.push(c);
    }
    groupMemo.set(parent, m);
  }
  return m.get(s) ?? [];
}

/** The unit's look-alike siblings (same tag and classes), from the unit or up to two wrappers above it. */
function lookalikes(unit: Element, min = 2): { item: Element; peers: Element[] } | null {
  fresh();
  let item: Element | null = unit;
  for (let i = 0; i < 3 && item && item.parentElement; i++, item = item.parentElement) {
    const s = sig(item);
    const it: Element = item;
    // Up to 24 look-alikes are enough to judge; a list of thousands is not measured in full.
    const peers: Element[] = [];
    for (const c of group(item.parentElement, s)) {
      if (c === it || box(c).h < 2) continue;
      peers.push(c);
      if (peers.length >= 24) break;
    }
    if (peers.length >= min) return { item, peers };
    // Only climb through wrappers that hold nothing else.
    if (item.parentElement.childElementCount > 1 && i > 0) break;
  }
  return null;
}

/** The element in `peer` at the place `label` holds in `item` (same tags and classes down the path). */
function samePlace(item: Element, label: Element, peer: Element): Element | null {
  const path: Element[] = [];
  for (let e: Element | null = label; e && e !== item; e = e.parentElement) path.unshift(e);
  let cur: Element = peer;
  for (const step of path) {
    const s = sig(step);
    const next = [...cur.children].find((c) => sig(c) === s);
    if (!next) {
      // Fall back to the label's own class anywhere in the peer.
      const cls = typeof label.className === 'string' ? label.className.trim().split(/\s+/)[0] : '';
      const fallback = cls ? peer.querySelector(`${label.tagName.toLowerCase()}.${CSS.escape(cls)}`) : null;
      return fallback && absentCheckoutBadge(item, label, peer, fallback) ? null : fallback;
    }
    cur = next;
  }
  return cur;
}

/**
 * A field the neighbours fill with other words: in two or more look-alike items the same
 * place holds short text with no digits that is not a disclosure (a topic kicker, a forum
 * rank, a job title, initials). Timestamps ("5h", "2 hours ago") have digits, so a "Sponsored"
 * where organic posts show their age still counts.
 */
function fieldValue(label: Element, unit: Element): boolean {
  const l = lookalikes(unit);
  if (!l) return false;
  const own = norm(label.textContent).toLowerCase();
  let words = 0;
  let checked = 0;
  for (const p of l.peers.slice(0, 12)) {
    const e = samePlace(l.item, label, p);
    if (!e) continue;
    checked++;
    const t = norm(e.textContent);
    if (t && t.length <= 30 && !/\d/.test(t) && t.toLowerCase() !== own) words++;
  }
  return words >= 2 && words * 2 >= checked;
}

/** One of several look-alike items, and most of the others carry no disclosure word. */
function repeatedWithout(unit: Element, label: Element | null): boolean {
  // Page sections are few: one other section of the same kind is enough (a "Sponsored" brand
  // row above a "Recently viewed" row).
  const l = lookalikes(unit) ?? (/^(SECTION|ARTICLE|ASIDE)$/.test(unit.tagName) ? lookalikes(unit, 1) : null);
  if (!l) return false;
  if (l.peers.length === 1) {
    const p = l.peers[0]!;
    const t = norm(p.textContent).toLowerCase();
    return !!label && !t.includes(norm(label.textContent).toLowerCase()) && !!p.querySelector('h1, h2, h3, h4, h5, h6, [role=heading]');
  }
  const word = label ? norm(label.textContent).toLowerCase() : '';
  let without = 0;
  for (const p of l.peers.slice(0, 16)) {
    const t = norm(p.textContent).toLowerCase();
    if (!word || !t.includes(word)) without++;
  }
  return without >= 2 && without * 2 >= Math.min(l.peers.length, 16);
}

// ------------------------------------------------------------------ unit size (B1b)

/**
 * Same-site story links in `root`: links that stay on the site, with a title of 25+
 * characters, to two or more different pages. A sponsored card links to one page (its image
 * and title share the href); a section, a story row or a list item with an ad slot in it links
 * to the site's own stories.
 */
function holdsStories(root: Element, min = 2): boolean {
  const targets = new Set<string>();
  for (const a of root.querySelectorAll('a[href]')) {
    if (leavesSite(a)) continue;
    const t = textOf(a);
    if (t.length < 25 || !/\s/.test(t)) continue;
    // Round 7: only stories that are shown (not a closed popover's "Learn more" links).
    if (a.getClientRects().length === 0) continue;
    const href = a.getAttribute('href') ?? '';
    let key = href;
    try {
      const u = new URL(href, location.href);
      key = u.pathname;
    } catch {
      /* keep raw */
    }
    targets.add(key);
    if (targets.size >= min) return true;
  }
  return false;
}

/**
 * The unit a label may take: `unit` when it holds none of the site's own stories; otherwise
 * the largest box around the label that holds none (the ad slot inside a story row), or null
 * when even that is only the label. A label inside an ad slot belongs to the slot.
 */
export function fitUnit(unit: Element, label: Element): Element | null {
  if (!holdsStories(unit)) {
    // One story with an ad slot of the page's own beside it (a story row whose second half is
    // a named slot: "<div class=Advertisement>"): the label belongs to the slot, not the story.
    // A sponsored card's label sits with its story in an unnamed card, and keeps the card.
    if (!holdsStories(unit, 1)) return unit;
    let slot: Element | null = null;
    // From above the label: a heading's own id ("Sponsored_videos") does not make it a slot.
    for (let e = label.parentElement; e && e !== unit; e = e.parentElement) {
      if (holdsStories(e, 1)) break;
      if (hasAdName(e) && !e.matches('h1, h2, h3, h4, h5, h6, [role=heading]')) slot = e;
    }
    // The slot must stand beside the story as its own branch of the unit. A shop card's
    // "Sponsored" chip or popover link is named like an ad too, but it sits in the same
    // branch as the product title: the card is the unit.
    let branch: Element | null = label;
    while (branch && branch.parentElement !== unit) branch = branch.parentElement;
    if (slot && branch && holdsStories(branch, 1)) slot = null;
    return slot ?? unit;
  }
  let best: Element | null = null;
  for (let e = label.parentElement; e && e !== unit; e = e.parentElement) {
    if (holdsStories(e)) break;
    best = e;
  }
  if (!best) return null;
  const b = box(best);
  return b.w >= 60 && b.h >= 30 ? best : null;
}

// ------------------------------------------------------------------ gate features (round 6)

/**
 * The placement evidence as numbers, for the learned label gate (gate.ts). The rules above
 * used each of these as a pass; here they are only inputs: an ad frame inside a dictionary
 * entry, or off-site links on every search result, no longer decide on their own.
 */
export function placementFeatures(unit: Element, label: Element | null): Record<string, number> {
  const named = [unit, unit.firstElementChild, ...(label ? ancestorsWithin(label, unit, 4) : [])].filter((e) => !e?.matches(HEAD));
  const l = lookalikes(unit) ?? (/^(SECTION|ARTICLE|ASIDE)$/.test(unit.tagName) ? lookalikes(unit, 1) : null);
  let fieldChecked = 0;
  let fieldWords = 0;
  let fieldSame = 0;
  let peersWithWord = 0;
  const others = new Set<string>();
  const word = label ? norm(label.textContent).toLowerCase() : '';
  if (l) {
    for (const p of l.peers.slice(0, 12)) {
      if (word && norm(p.textContent).toLowerCase().includes(word)) peersWithWord++;
      if (!label) continue;
      const e = samePlace(l.item, label, p);
      if (!e) continue;
      fieldChecked++;
      const t = norm(e.textContent);
      if (t.toLowerCase() === word) fieldSame++;
      else if (t && t.length <= 30 && !/\d/.test(t)) {
        fieldWords++;
        others.add(t.toLowerCase());
      }
    }
  }
  const nPeers = l ? Math.min(12, l.peers.length) : 0;
  return {
    pl_iframe: unit.matches('iframe') || unit.querySelector('iframe') ? 1 : 0,
    pl_adName: hasAdName(...named) ? 1 : 0,
    pl_emptySlot: emptySlot(unit, label) ? 1 : 0,
    pl_declared: declaredAd(unit, label) ? 1 : 0,
    pl_offsiteShare: offsiteShare(unit),
    pl_peers: nPeers,
    pl_peersWithWord: nPeers ? peersWithWord / nPeers : 0,
    pl_fieldChecked: nPeers ? fieldChecked / nPeers : 0,
    pl_fieldWords: fieldChecked ? fieldWords / fieldChecked : 0,
    // Not a gate input (gateNames.ts): how many distinct other values the field holds, for the
    // field-value guard (shared/gateGuards.ts).
    pl_fieldDistinct: others.size,
    pl_fieldSame: fieldChecked ? fieldSame / fieldChecked : 0,
    pl_textBefore: label ? Math.min(400, textBefore(unit, label)) : -1,
    pl_longParagraph: longParagraph(unit) ? 1 : 0,
    pl_plainText: Math.min(3000, plainText(unit)),
    pl_stories: holdsStories(unit) ? 2 : holdsStories(unit, 1) ? 1 : 0,
    pl_runsOn: label && runsOn(label) ? 1 : 0,
    pl_endsPhrase: label && endsPhrase(label) ? 1 : 0,
    pl_userCard: label && userCard(label) ? 1 : 0,
    pl_overMedia: label && overMedia(label) ? 1 : 0,
    pl_initials: label && initials(label) ? 1 : 0,
    pl_sponsorWall: label && sponsorWall(unit, word) ? 1 : 0,
  };
}

/**
 * Absolute guard for the label gate: the label is one chip in a row of chips (a job's skill
 * tags "Ads · Trafficking · GAM", a tool's topic tags): two or more sibling elements of about
 * its height holding short words of their own. A disclosure badge stands alone, or beside one
 * other badge at most.
 */
export function chipRow(label: Element, unit: Element): boolean {
  const p = label.parentElement;
  if (!p) return false;
  const lb = box(label);
  // A box the size of an advert that is its own label (a slot showing only its word) is no chip.
  if (lb.h <= 0 || (label === unit && lb.w >= 200 && lb.h >= 90)) return false;
  const sig = (e: Element) => `${e.tagName}|${typeof e.className === 'string' ? e.className.trim() : ''}`;
  const mine = sig(label);
  let chips = 0;
  for (const c of p.children) {
    if (c === label) continue;
    const t = norm(c.textContent);
    if (!t || t.length > 25 || /\d/.test(t)) continue;
    const b = box(c);
    if (b.h <= 0 || b.h > lb.h * 1.6 || Math.abs(b.y - lb.y) > lb.h * 2.5) continue;
    // A sibling built exactly like the label is another chip of the same row.
    chips += sig(c) === mine && mine.includes('|') && mine.split('|')[1] ? 2 : 1;
    if (chips >= 2) return true;
  }
  // The label's place in the look-alike items holds a row of chips built like it.
  const l = lookalikes(unit) ?? null;
  if (!l || !mine.split('|')[1]) return false;
  for (const peer of l.peers.slice(0, 8)) {
    const e = samePlace(l.item, label, peer);
    const row = e?.parentElement;
    if (!row) continue;
    let same = 0;
    for (const c of row.children) if (sig(c) === mine && norm(c.textContent).length <= 25) same++;
    if (same >= 2) return true;
  }
  return false;
}
