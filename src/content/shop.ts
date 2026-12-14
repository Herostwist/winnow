/**
 * Round 9: "Sponsored" on a product card in a shop's list.
 *
 * The gate was trained mostly on publishers' pages and is unsure of the word on a product card
 * (0.05 to 0.98 on tuning shops). The list itself settles it: four or more look-alike cards, each
 * with a picture and a price, at different prices, the word standing alone as a label on some of
 * them and absent from others. A list whose every card carries the word proves nothing (small ads
 * are all "ads"), and a listing the site's own customer paid to lift ("Promoted", "Featured") is
 * not called an advert by the page, so neither is decided here.
 *
 * What looks alike but is not paid for: a gallery of animals or children to sponsor ("Sponsored" =
 * has a sponsor). Its cards ask for the sponsorship themselves, and cost the same.
 */
import { box, shown } from './dom.ts';

const CUR = '(?:[$£€¥₹₺₽₴₩＄￡￥￦]|USD|EUR|GBP|CHF|PLN|zł|kr\\.?|Kč|Ft|lei|円|元|원|TL|Rs\\.?)';
const PRICE = new RegExp(`${CUR}\\s?(\\d[\\d.,' ]*)|(\\d[\\d.,' ]*)\\s?${CUR}(?![\\p{L}])`, 'u');
const TIER = /promot|featured|boost|highlight|top/i;
/** A control that asks for a sponsorship, an adoption or a gift. */
const GIVING = /\b(?:sponsor(?!ed\b|is[ée])|adopt|parrain|apadrin|adotta|patenschaft|pate werden|donat|donner|spenden?\b)/i;
// A badge and heading in one link concatenate as "SponsoredQuay" in
// textContent. Preserve that boundary without changing the text of a
// sponsorship request, including a request split across inline elements.
function productText(node: Node): string {
  const raw = node.textContent ?? '';
  if (!(node instanceof HTMLAnchorElement)) return raw;
  const badge = node.firstElementChild;
  if (!badge?.matches('small,span') || !/\bsponsored$/i.test(badge.textContent?.trim() ?? '') ||
      !node.querySelector('img') || !node.querySelector('h2,h3,h4')) return raw;
  return [...node.childNodes].map(n => n === badge ? n.textContent + ' ' : n.textContent).join('');
}

const memo = new WeakMap<Element, { at: number; count: number; width: number; cards: Element[] }>();

const priceOf = (el: Element): string | null => {
  const m = PRICE.exec((el.textContent ?? '').slice(0, 3000));
  return m ? (m[1] ?? m[2] ?? '').replace(/\D/g, '') || null : null;
};
const pictured = (el: Element): boolean => {
  for (const m of el.querySelectorAll('img, picture, video')) {
    const r = box(m);
    if (r.w >= 60 && r.h >= 60) return true;
  }
  // Pictures further down load on scroll; their place in the card counts.
  return !!el.querySelector('img[loading="lazy"], img[data-src], picture source');
};

/** One product, not a section holding several items: one linked title, no list of pictured parts. */
const oneItem = (c: Element): boolean => {
  if (c.querySelectorAll('article, [role=article]').length >= 2) return false;
  const to = new Set<string>();
  for (const h of c.querySelectorAll('h1, h2, h3, h4, h5, h6, [role=heading]')) {
    const a = h.closest('a[href]') ?? h.querySelector('a[href]');
    if (a) to.add((a.getAttribute('href') ?? '').split(/[?#]/)[0]!);
  }
  return to.size <= 1;
};

/** The look-alike priced cards of `list`, or none when they do not form a shop's list. */
function cardsOf(list: Element): Element[] {
  const now = performance.now();
  const m = memo.get(list);
  if (m && m.count === list.childElementCount && now - m.at < 1500) return m.cards;
  let cards: Element[] = [];
  if (list.childElementCount >= 4 && list.childElementCount <= 400) {
    const byTag = new Map<string, Element[]>();
    for (const c of list.children) {
      const b = box(c);
      if (b.w < 100 || b.h < 100) continue;
      const k = `${c.tagName}${Math.round(b.w / 24)}`;
      const group = byTag.get(k);
      if (group) group.push(c);
      else byTag.set(k, [c]);
    }
    const alike = [...byTag.values()].sort((a, b) => b.length - a.length)[0] ?? [];
    const priced = alike.slice(0, 60).map((c) => [c, priceOf(c)] as const).filter(([c, p]) => p && pictured(c) && oneItem(c));
    if (priced.length >= 4 && priced.length >= 0.6 * Math.min(60, alike.length) && new Set(priced.map(([, p]) => p)).size >= 3) cards = priced.map(([c]) => c);
    if (cards.some((c) => [...c.querySelectorAll('a, button, [role=button]')].some((a) => GIVING.test(productText(a).trim().slice(0, 60))))) cards = [];
  }
  // Keep the peer width as measured. The first card can be hidden by the
  // time lazy images and disclosures on later cards arrive.
  const width = cards.length ? Math.round(box(cards[0]!).w / 24) : 0;
  memo.set(list, { at: now, count: list.childElementCount, width, cards });
  return cards;
}

/** A checkout within one unambiguous product. A link to a product is
 * independent of the purchase action. A price alone is insufficient. */
function hasCartAction(el: Element): boolean {
  if (el.querySelectorAll('a[href]').length !== 1 ||
      el.querySelector('form, iframe, [role=list], nav, table')) return false;
  const buttons = [...el.querySelectorAll('button, [role=button]')];
  return buttons.filter(b => CART.test((b.textContent ?? '').trim())).length === 1 &&
    !buttons.some(b => GIVING.test((b.textContent ?? '').trim()));
}

/**
 * A typography class shared by a product summary and a paid badge does
 * not put those two fields in the same place. Only discard that fallback
 * when both cards have matching checkout rows, one with just the same
 * button and the other with the button plus this single disclosure.
 * Keep comparing any other words in that row, including catalogue values.
 */
export function absentCheckoutBadge(item: Element, label: Element, peer: Element, fallback: Element): boolean {
  if (label.textContent?.trim().toLowerCase() !== 'sponsored' || label.closest('a,button,[role=button]') ||
      !hasCartAction(item) || !hasCartAction(peer)) return false;
  const button = (card: Element) => [...card.querySelectorAll('button,[role=button]')].find(b => CART.test(b.textContent?.trim() ?? ''))!;
  const own = button(item);
  const other = button(peer);
  const words = (el: Element) => el.textContent?.replace(/\s+/g, '').toLowerCase() ?? '';
  if (words(own) !== words(other)) return false;
  let row = own.parentElement;
  let match = other.parentElement;
  for (let depth = 0; depth < 5 && row && match && row !== item && match !== peer; depth++) {
    if (row.tagName !== match.tagName || row.querySelector('a,img') || match.querySelector('a,img')) return false;
    if (row.contains(label)) {
      if (match.contains(fallback) || words(match) !== words(other) ||
          words(row) !== words(own) + words(label)) return false;
      // The fallback must belong to a distinct product branch on both
      // cards. A moved field in the same branch still counts.
      const product = (card: Element, action: Element) => {
        let part = card.querySelector('a[href]')!;
        while (part.parentElement && part.parentElement !== card &&
               !part.parentElement.contains(action)) part = part.parentElement;
        return part;
      };
      const selector = label.tagName.toLowerCase() + '.' + CSS.escape(label.classList[0]!);
      return product(peer, match).contains(fallback) && !!product(item, row).querySelector(selector);
    }
    row = row.parentElement;
    match = match.parentElement;
  }
  return false;
}

/** Nested checkout strips can be eight or more wrappers below the
 * product. Only extend the search for a concrete checkout action. */
export function shopCardAround(el: Element): Element | null {
  for (let c: Element | null = el, i = 0; c && i < 12 && c !== document.body; c = c.parentElement, i++) {
    const p: Element | null = c.parentElement;
    if (!p || p.childElementCount < 4 || p.childElementCount > 400) continue;
    const sample = cardsOf(p);
    if (!sample.length) continue;
    if (sample.includes(c)) return i < 8 || hasCartAction(c) ? c : null;
    // The bounded sample establishes the list, not the last possible
    // product. Validate a later card individually against the same peers.
    if (p.childElementCount > 60 && c.tagName === sample[0]!.tagName &&
        Math.round(box(c).w / 24) === memo.get(p)?.width && box(c).h >= 100 &&
        priceOf(c) && pictured(c) && oneItem(c) && hasCartAction(c) && !sponsorshipAppeal(c)) return c;
  }
  return null;
}

// Optional evidence for a brand disclosure inside the product link. A
// local action is not part of the product just because it sits next to
// Add to basket. Require the same checkout layout on ordinary products.
function linkedCheckout(el: Element): 'stock' | 'save' | null {
  if (!hasCartAction(el) || el.closest('form') || el.querySelector('input, select, textarea, [contenteditable]')) return null;
  const actions = el.querySelectorAll('button,[role=button]');
  const cart = actions[0];
  if (!cart || cart.parentElement !== el || !CART.test(cart.textContent?.trim() ?? '')) return null;
  if (actions.length === 1 && cart === el.lastElementChild) {
    const status = cart.previousElementSibling;
    if (status?.matches('p,span') && !status.childElementCount &&
        /^in stock$/i.test(status.textContent?.trim() ?? '') && checkoutPrice(el, true)) return 'stock';
  }
  const save = actions[1];
  if (actions.length !== 2 || !save || save !== el.lastElementChild || cart.nextElementSibling !== save ||
      !save.matches('button') || save.shadowRoot || save.childElementCount ||
      save.matches('[aria-labelledby],[aria-controls],[aria-haspopup],[aria-expanded],[form],[popovertarget],[title]') ||
      !/^save for later$/i.test(save.getAttribute('aria-label') ?? '') ||
      !/^[♡♥]?$/u.test(save.textContent?.trim() ?? '')) return null;
  return checkoutPrice(el) ? 'save' : null;
}

function printedFragment(node: Element): boolean {
  if (!shown(node) || node.matches('[role],[aria-hidden=true],[aria-label],[aria-labelledby],[inert],[tabindex],[onclick]')) return false;
  const style = getComputedStyle(node);
  if (parseFloat(style.fontSize) < 8 || Number(style.opacity) < 0.5 || style.clipPath !== 'none' || style.clip !== 'auto') return false;
  for (const pseudo of ['::before', '::after']) {
    if (!/^(?:none|normal|"")$/.test(getComputedStyle(node, pseudo).content)) return false;
  }
  return true;
}

// A declared badge can contain a passive brand and a literal disclosure
// with its own span. Authenticate the brand against the title,
// not just another card's badge. Collapsed peers can establish structure
// but only a visible, complete badge can supply a new decision.
function brandSpan(badge: Element, measure: boolean): boolean {
  const brand = badge.firstChild;
  const end = badge.lastChild;
  const separate = end instanceof HTMLSpanElement;
  if (separate && (end.shadowRoot || end.childNodes.length !== 1 || !(end.firstChild instanceof Text) ||
      !/^sponsored$/i.test(end.textContent.trim()) || !(brand?.nextSibling instanceof Text) ||
      !/^\s*[|·•]\s*$/.test(brand.nextSibling.data))) return false;
  if ((!separate && (!(end instanceof Text) || !/^\s*[|·•]\s*sponsored\s*$/i.test(end.data))) ||
      badge.childNodes.length !== (separate ? 3 : 2) || !(brand instanceof HTMLSpanElement) ||
      brand.childNodes.length !== 1 || !(brand.firstChild instanceof Text) || brand.shadowRoot ||
      !badge.parentElement?.matches('a[href]') ||
      !badge.parentElement.querySelector('h2,h3,h4')?.textContent?.trim().toLowerCase()
        .startsWith(brand.textContent.trim().toLowerCase() + ' ')) return false;
  if (!measure) return true;
  if (badge.closest('[aria-hidden=true],[inert]') || !printedFragment(badge) ||
      [...badge.children].some(part => part.matches('[title],[contenteditable]') || !printedFragment(part))) return false;
  const range = document.createRange();
  range.selectNodeContents(end);
  const a = brand.getBoundingClientRect();
  const b = range.getBoundingClientRect();
  return a.width >= 8 && b.width >= 8 && a.height >= 8 && b.height >= 8 &&
    a.top < b.bottom && b.top < a.bottom && Math.abs(a.right - b.left) <= 16;
}

/** A separate badge within the product destination, never a standalone
 * link to a section, glossary or sponsorship page. The same-site link
 * check in placement still applies to every other link. */
export function productLinkBadge(el: Element, label: Element, link: Element): boolean {
  if (link !== el.firstElementChild || link.firstElementChild !== label ||
      !/(?:^|[|·•]\s*)sponsored$/i.test(label.textContent?.trim() ?? '') ||
      !label.matches('small,span') || (label.childElementCount && !brandSpan(label, false)) ||
      !link.querySelector('img') || link.querySelectorAll('h2,h3,h4').length !== 1 ||
      !link.querySelector('h2,h3,h4')?.textContent?.trim() ||
      link.querySelector('button,[role=button]') || !hasCartAction(el) || sponsorshipAppeal(el)) return false;
  if (el.querySelectorAll('button,[role=button]').length !== 1 || !checkoutPrice(el)) {
    if (!/[|·•]\s*sponsored$/i.test(label.textContent?.trim() ?? '') || !linkedCheckout(el)) return false;
  }
  return shopDisclosure(el, label, 'sponsored');
}

/** Is `el` a product card whose own word `label` (the text `word`) says it is paid for? */
export function shopDisclosure(el: Element, label: Element, word: string): boolean {
  if (TIER.test(word) || shopCardAround(el) !== el) return false;
  // The word stands alone: its element holds nothing else, and no text runs on beside it.
  const own = (label.textContent ?? '').replace(/\s+/g, ' ').trim();
  const extended = own.length > word.length + 4 ||
    (word.toLowerCase() === 'sponsored' && /[|·•]\s*sponsored$/i.test(own));
  const checkout = extended && label.parentElement?.matches('a[href]') ? linkedCheckout(el) : null;
  if (extended) {
    // A brand followed by a disclosure can be longer than a bare badge.
    // Require the same brand in a linked product title and an independent
    // checkout action on comparable products without disclosures.
    const brand = /^([\p{L}\p{N}][\p{L}\p{N} &'-]{1,27}?)\s*[|·•]\s*sponsored$/iu.exec(own)?.[1];
    if (!brand || word.toLowerCase() !== 'sponsored' ||
        (label.childElementCount && !declaredRetailBadge(el, label)) ||
        label.closest('button, [role=button]') ||
        (label !== el.firstElementChild && !(label.parentElement === el.firstElementChild &&
          label.parentElement?.matches('a[href]') && label === label.parentElement.firstElementChild)) ||
        (!checkout && !checkoutPrice(el)) || sponsorshipAppeal(el) ||
        !el.querySelector('a[href] h2, a[href] h3, a[href] h4')?.textContent?.trim().toLowerCase().startsWith(brand.toLowerCase() + ' ')) return false;
  }
  if (extended || (label.parentElement?.matches('a[href]') && label.parentElement.querySelector('img'))) {
    // Compare like for like. Plain and co-branded badges both count
    // as labelled, and a neighbouring editorial card isn't a product.
    let regular = 0;
    for (const card of cardsOf(el.parentElement!)) {
      if (card === el || (checkout ? linkedCheckout(card) !== checkout : !checkoutPrice(card)) ||
          [...card.querySelectorAll('small, span, b, strong, div')].some(e =>
          !e.childElementCount && /(?:^|[|·•]\s*)(?:sponsored|ad|advertisement|patrocinado)$/i.test(e.textContent?.trim() ?? ''))) continue;
      if (++regular >= 2) break;
    }
    if (regular < 2) return false;
  }
  for (const n of label.parentElement?.childNodes ?? []) if (n.nodeType === 3 && (n.textContent ?? '').trim().length > 2) return false;
  const alone = new RegExp(`(^|\\s)${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`, 'i');
  let plain = 0;
  for (const c of cardsOf(el.parentElement!)) {
    if (c === el) continue;
    const leaf = [...c.querySelectorAll('span, div, p, small, b, strong')].some((e) => !e.childElementCount && alone.test((e.textContent ?? '').trim()) && (e.textContent ?? '').trim().length <= word.length + 4);
    if (!leaf && ++plain >= 2) return true;
  }
  return false;
}

/** The short field before a product's picture or name. Wrappers, emphasis
 * and decorative icons can vary by value. Stop before reading the title,
 * price or controls as part of the field. This is only evidence to keep. */
function productPrefix(card: Element): string {
  const walk = document.createTreeWalker(card, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let value = '';
  for (let i = 0; i < 40; i++) {
    const n = walk.nextNode();
    if (!n) break;
    if (n instanceof Element) {
      if (n.matches('img, picture, h1, h2, h3, h4, [role=heading]')) {
        // Decorative stars and other pictograms can prefix just the
        // featured products, with or without aria-hidden.
        const field = value.trim().replace(/^[\p{So}\ufe0f\s]+/u, '').replace(/\s+/g, ' ').toLowerCase();
        return field.length <= 40 && /\p{L}/u.test(field) && !PRICE.test(field) ? field : '';
      }
      if (n.matches('input, button, [role=button]')) break;
    } else if (!n.parentElement?.closest('script, style, svg, [hidden], [aria-hidden=true]')) {
      value += n.textContent ?? '';
      if (value.length > 160) break;
    }
  }
  return '';
}

const RETAIL_BADGE = /^(?:new|sale|on sale|bestseller|best seller|exclusive|clearance|in stock)$/i;

// An explicit equivalence, in either direction. A reference to who
// pays for shipping or to sponsorship in general is not this statement.
const PAID_ITEMS = 'paid (?:placements|listings|results|products|advertisements)';
const MARKED = '(?:labelled|labeled|marked)';
const DISCLOSURE = '["“‘\']?sponsored["”’\']?';
const GOODS = '(?:items|products|listings|results)';
const PAID_KEY = new RegExp('^(?:' + PAID_ITEMS + ' are ' + MARKED + ' ' + DISCLOSURE +
  '|(?:' + GOODS + ' ' + MARKED + ' ' + DISCLOSURE + '|' + DISCLOSURE + ' ' + GOODS + ') are ' + PAID_ITEMS + ')\\.?$', 'i');

// A seller paying the store for prominence is different from a donor
// paying towards the price. Require an explicit mapping to the marked
// items and consume the whole statement, including any trailing terms.
const SELLER_KEY = new RegExp('^(?:sellers|merchants|brands|advertisers) pay (?:us )?to (?:feature|promote|highlight) (?:the )?' +
  GOODS + ' ' + MARKED + ' ' + DISCLOSURE + '(?:\\. prices (?:per (?:unit|item|metre|meter|yard|kg|litre)|include (?:tax|vat)))?\\.?$', 'i');

function controlsFor(list: Element, bar: HTMLElement): boolean {
  if (!bar.matches('nav,div,[role=toolbar]') || bar.childElementCount > 8 || bar.shadowRoot ||
      !bar.querySelector('input[type=search]')) return false;
  for (const part of bar.childNodes) {
    if (!(part instanceof HTMLElement)) {
      if (part.nodeType === Node.TEXT_NODE && part.textContent?.trim()) return false;
      continue;
    }
    const text = part.textContent?.trim() ?? '';
    if (part instanceof HTMLAnchorElement && list.id && part.getAttribute('href') === '#' + list.id &&
        !text && part.childElementCount === 1 && part.firstElementChild?.matches('img')) continue;
    if (part.matches('label') && part.childElementCount === 1 && part.firstElementChild?.matches('input[type=search]') &&
        /^(?:find|search|filter)(?: products| items)?[: ]*$/i.test(text)) continue;
    if (part.childElementCount || part.shadowRoot) return false;
    if (part.matches('input[type=search]') ||
        (part.matches('button') && /^(?:reverse(?: order)?|filter|sort(?: by price)?|(?:under|over|below) [$£€]\d+(?:\.\d{2})?)$/i.test(text)) ||
        (part.matches('strong,span,output') && /^(?:bag|basket|cart) \(\d+\)$/i.test(text))) continue;
    return false;
  }
  return true;
}

/** Allow an isolated sorting selector, never an additional explanation,
 * link or competing section between a payment declaration and the grid. */
function sortSelector(bar: HTMLElement): boolean {
  if (!bar.matches('div,nav,form,label,[role=toolbar]')) return false;
  const select = bar.querySelector('select');
  if (!select || bar.querySelectorAll('select').length !== 1 || bar.querySelector('a,button,input,article,img,h1,h2,h3,h4,[role=heading]')) return false;
  const prompt = (bar.textContent ?? '').replace(select.textContent ?? '', '').trim().replace(/\s+/g, ' ');
  return /^(?:sort|order)(?: by)?\s*:?$/i.test(prompt);
}

/** Skip only a compact integer count. An arbitrary live message or
 * explanation in an output element can change the meaning of the key. */
function productCount(el: HTMLElement): boolean {
  if (!el.matches('output,[role=status],div,span') || el.childElementCount || el.shadowRoot) return false;
  const text = el.textContent?.trim().replace(/\s+/g, ' ') ?? '';
  return (el.matches('output') && !text) ||
    /^(?:(?:showing )?\d+ (?:results?|items?|products?)|(?:bag|cart|basket)(?: \(\d+\)|:? \d+(?: items?)?))$/i.test(text);
}

/** A shop may give an explicit key for its placement badges. Require a
 * complete affirmative statement between this shop heading and this list.
 * Don't search the page for those words, skip prose or inherit a key from
 * another collection. A declaration alone never establishes an ad. */
function paidKey(list: Element, products?: ReadonlySet<string>): boolean {
  const previous = (el: Element) => {
    let node = el.previousSibling;
    while (node && (node.nodeType === Node.COMMENT_NODE ||
        (node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()))) node = node.previousSibling;
    return node instanceof HTMLElement ? node : null;
  };
  let key = previous(list);
  for (let i = 0; i < 4 && key; i++) {
    const inventory = products && key.matches('output') && !key.childElementCount && !key.shadowRoot &&
      /^(.{1,80}) [·–-] (?:in stock|available|ready for (?:pickup|collection|delivery))$/i.exec(key.textContent?.trim() ?? '');
    if (!productCount(key) && !sortSelector(key) && !(inventory && products?.has(inventory[1])) &&
        !(products && controlsFor(list, key))) break;
    key = previous(key);
  }
  if (!key?.matches('p,div') || key.closest('[aria-hidden=true], [inert]')) return false;
  const words = key.innerText.trim().replace(/\s+/g, ' ');
  if (words !== key.textContent?.trim().replace(/\s+/g, ' ')) return false;
  // A separate trailing help link is outside the product. Retain the
  // link and require the preceding sentence to stand on its own.
  const help = key.lastElementChild;
  let declaration = words;
  if (help instanceof HTMLAnchorElement && help.origin === location.origin && !help.childElementCount &&
      /^(?:learn more|more information|how it works|why am i seeing (?:this|these)\?)$/i.test(help.innerText.trim()) &&
      words.endsWith('. ' + help.innerText.trim())) declaration = words.slice(0, -help.innerText.trim().length).trim();
  if (!PAID_KEY.test(declaration) && !(products && SELLER_KEY.test(declaration))) return false;
  // Emphasis does not change the meaning. Ensure the whole sentence
  // really is printed, including any styled fragments and qualifiers.
  const fragments = key.querySelectorAll('*');
  if (fragments.length > 8) return false;
  const rect = key.getBoundingClientRect();
  for (const part of [key, ...fragments]) {
    if (!printedFragment(part) ||
        (part !== key && !part.matches('strong,b,i,em,span') && !(part === help && declaration !== words))) return false;
    if (part !== key) {
      const span = part.getBoundingClientRect();
      if (span.width < 1 || span.height < 8 || span.right <= rect.left || span.left >= rect.right ||
          span.bottom <= rect.top || span.top >= rect.bottom) return false;
    }
  }
  const grid = list.getBoundingClientRect();
  if (rect.width < 80 || rect.height < 8 || rect.bottom > grid.top + 2 || grid.top - rect.bottom > 160 ||
      rect.right <= grid.left || rect.left >= grid.right || key.scrollHeight > key.clientHeight + 1) return false;
  const title = previous(key);
  if (!title?.matches('h1,h2,h3,h4,[role=heading]') || !shown(title) || !title.innerText.trim()) return false;
  const before = title.previousElementSibling;
  if (before && !before.matches('h1,style,script')) return false;
  const header = (before?.matches('h1') ? before.innerText + ' ' : '') + title.innerText;
  return !/\b(?:not|no|paid|sponsor\w*|donat\w*|donor\w*|rescue|fundrais\w*|charit\w*|adopt\w*|format|badge|status|field|labels?)\b/i.test(header) &&
    !describesOriginals(list);
}

/** The new evidence must never take a second task or a message along
 * with the product. Account for each visible price and each text node,
 * even when delivery, price and button appear in a different order. */
function simpleCheckout(item: Element, label: Element): boolean {
  const link = item.firstElementChild;
  const title = link?.querySelector('h2,h3,h4');
  const cart = item.querySelector('button');
  if (!(link instanceof HTMLAnchorElement) || link.origin !== location.origin || !title || !cart ||
      !shown(title) || !shown(cart) || cart.disabled || cart.closest('form') ||
      item.shadowRoot || item.localName.includes('-') || item.matches('[onclick],[tabindex],[contenteditable],[role]') ||
      cart.matches('[aria-labelledby],[form]') ||
      !CART.test((cart.getAttribute('aria-label') ?? cart.textContent ?? '').trim())) return false;
  const walk = document.createTreeWalker(item, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let price = false;
  let delivery = false;
  let rating = false;
  let budget = 80;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (--budget < 0) return false;
    if (n instanceof Element) {
      if (n.shadowRoot || !n.matches('a,img,h2,h3,h4,small,span,p,div,strong,b,i,em,button,br') ||
          n.matches('[usemap],[role],[tabindex],[contenteditable],[aria-live],[aria-controls],[aria-haspopup],[popovertarget],[onclick]:not(button)')) return false;
      continue;
    }
    if (cart.contains(n) || title.contains(n) || label.contains(n)) continue;
    const line = n.textContent?.trim().replace(/\s+/g, ' ');
    if (!line) continue;
    const shipping = line.replace(/\b[A-Z]{2} (?=delivery|shipping|pickup)/, '');
    if (!delivery && /^(?:(?:free|standard|express) )?(?:delivery|shipping|pickup)$/i.test(shipping)) {
      delivery = true;
      continue;
    }
    if (!rating && /^[·•]?\s*(?:[0-4](?:[.,]\d+)?|5(?:[.,]0+)?)(?: (?:out of 5 )?stars?|\s*\/\s*5)$/i.test(line)) {
      rating = true;
      continue;
    }
    if (price || PRICE.exec(line)?.[0].trim() !== line || !n.parentElement || !shown(n.parentElement) ||
        n.parentElement.closest('[aria-hidden=true],[inert]')) return false;
    const style = getComputedStyle(n.parentElement);
    if (style.clipPath !== 'none' || style.clip !== 'auto' || Number(style.opacity) < 0.5) return false;
    const range = document.createRange();
    range.selectNodeContents(n);
    const amount = range.getBoundingClientRect();
    const card = item.getBoundingClientRect();
    if (amount.height < 8 || amount.width < 8 || amount.left < card.left || amount.right > card.right ||
        amount.top < card.top || amount.bottom > card.bottom) return false;
    price = true;
  }
  return price && delivery;
}

/** The normal linked-product checks must already have succeeded. A
 * varying field remains ambiguous if it includes creators, formats or
 * other unknown values. Accept only an unambiguous retail badge row. */
export function declaredRetailBadge(el: Element, label: Element): boolean {
  const list = el.parentElement;
  if (!list || list.childElementCount > 32 || label !== el.firstElementChild?.firstElementChild ||
      !el.firstElementChild.matches('a[href]') || !shown(label) || !paidKey(list) ||
      !hasCartAction(el) || sponsorshipAppeal(el) || !simpleCheckout(el, label)) return false;
  let ordinary = 0;
  for (const item of list.children) {
    const link = item.firstElementChild;
    const badge = link?.firstElementChild;
    if (!link?.matches('a[href]') || !badge?.matches('small,span') || (badge.childElementCount && !brandSpan(badge, item === el)) ||
        link.childElementCount !== 3 || !link.querySelector('img') || !link.querySelector('h2,h3,h4') ||
        item.querySelector('input,select,textarea,iframe,video,form,nav,[contenteditable]') ||
        item.querySelectorAll('button,[role=button],a[href]').length !== 2 || !checkoutPrice(item)) return false;
    const value = badge.textContent?.trim() ?? '';
    if (/(?:^|[|·•]\s*)sponsored$/i.test(value)) continue;
    if (!RETAIL_BADGE.test(value) &&
        !/^(?:new today|staff pick|low stock|back in stock|online only|only \d+ left|\d{1,2}% off|last chance|limited edition)$/i.test(value)) return false;
    ordinary++;
  }
  return ordinary >= 2;
}

// Compact products may use a short landscape thumbnail and an Add
// button named for that exact product. Validate every child, including
// filtered siblings, so reordering doesn't redefine an availability badge.
// Only the visible product can supply a new verdict.
export function declaredProduct(el: Element, label: Element): boolean {
  const list = el.parentElement;
  if (!list || list.childElementCount < 4 || list.childElementCount > 32 ||
      label !== el.firstElementChild || !/^sponsored$/i.test(label.textContent?.trim() ?? '') ||
      !printedFragment(label) || sponsorshipAppeal(el)) return false;
  const products = new Set<string>();
  const prices = new Set<string>();
  let regular = 0;
  for (const item of list.children) {
    const [badge, link, price, cart] = item.children;
    if (item.tagName !== el.tagName || item.childElementCount !== 4 ||
        !badge.matches('span,small,strong') || badge.childElementCount ||
        !(link instanceof HTMLAnchorElement) || link.origin !== location.origin || link.childElementCount !== 2 ||
        !price.matches('div,span,p') || price.childElementCount ||
        !(cart instanceof HTMLButtonElement) || cart.disabled || cart.form || cart.childNodes.length !== 1 ||
        cart.childElementCount || !/^add(?: to (?:basket|cart|bag))?$/i.test(cart.textContent?.trim() ?? '')) return false;
    const [photo, title] = link.children;
    if (!photo.matches('img') || !title.matches('b,strong,span,h2,h3,h4') || title.childElementCount) return false;
    for (const part of [item, badge, link, photo, title, price, cart]) {
      if (part.shadowRoot || part.localName.includes('-') ||
          part.matches('[role],[aria-labelledby],[aria-controls],[aria-live],[contenteditable],[tabindex],[inert],[aria-hidden=true]') ||
          (part !== cart && part.hasAttribute('aria-label')) ||
          (part !== cart && part !== link && part.hasAttribute('onclick'))) return false;
    }
    for (const parent of [item, link]) {
      if ([...parent.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())) return false;
    }
    const name = title.textContent?.trim() ?? '';
    const action = cart.getAttribute('aria-label')?.trim().toLowerCase();
    const cost = price.textContent?.trim().replace(/ (?:each|per (?:unit|item))$/i, '') ?? '';
    if (!name || name.length > 80 || products.has(name) || GIVING.test(name) ||
        !cost || PRICE.exec(cost)?.[0] !== cost || !priceOf(price) ||
        (action ? action !== 'add ' + name.toLowerCase() && !CART.test(action) : !CART.test(cart.textContent!.trim()))) return false;
    if (item === el && (!shown(cart) || !shown(title) || !shown(price) || !shown(photo) ||
        box(photo).w < 60 || box(photo).h < 40 || box(photo).w * box(photo).h < 3600)) return false;
    products.add(name);
    prices.add(priceOf(price)!);
    const status = badge.textContent?.trim() ?? '';
    if (/^sponsored$/i.test(status)) continue;
    if (!RETAIL_BADGE.test(status) && !/^available$/i.test(status)) return false;
    regular++;
  }
  if (regular < 2 || prices.size < 2 || !paidKey(list, products)) return false;
  declarations.set(el, { list, products });
  return true;
}

// A category switch can change what the badge means without changing
// a single card. Revalidate the external key once per list per DOM flush.
const declarations = new WeakMap<Element, { list: Element; products: Set<string> }>();
export function lostDeclaration(el: Element, checks: Map<Element, boolean>): boolean {
  const evidence = declarations.get(el);
  if (!evidence) return false;
  const { list, products } = evidence;
  if (el.parentElement === list) {
    if (!checks.has(list)) checks.set(list, paidKey(list, products));
    if (checks.get(list)) return false;
  }
  declarations.delete(el);
  return true;
}

type ProductPosition = 'before' | 'after';

/** Compare the short printed line above the artwork or between the title
 * and the price. A wrapper can have no box (display:contents), so use
 * rendered text ranges. Ignore the title, delivery line and controls. */
function productFields(card: Element, label?: Element) {
  const link = card.querySelector('a[href]');
  if (!link || (label && link.contains(label)) || !hasCartAction(card)) return null;
  const photo = link.querySelector('img');
  if (!photo) return null;
  // There is one product link. Its text can name the item without a
  // heading, or just the picture can be linked with the name alongside.
  const headings = 'h1,h2,h3,h4,[role=heading]';
  const title = link.querySelector(headings) ?? card.querySelector(headings + ',h5,h6,[itemprop=name]') ??
    (link.textContent?.trim() ? link : null);
  const image = photo.getBoundingClientRect();
  if (!image.height) return null;
  let heading = title?.getBoundingClientRect();
  const walk = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const parts: { node: Node; text: string; rect: DOMRect }[] = [];
  let price: DOMRect | undefined;
  for (let i = 0; i < 48; i++) {
    const n = walk.nextNode();
    if (!n) break;
    const parent = n.parentElement;
    const text = n.textContent?.trim();
    if (!text || !parent || parent.closest('a,button,[role=button],script,style,svg,[hidden],[aria-hidden=true]')) continue;
    range.selectNodeContents(n);
    const rect = range.getBoundingClientRect();
    if (!rect.width || !rect.height || getComputedStyle(parent).visibility !== 'visible') continue;
    // A plain title outside the link often repeats the image description.
    if (!heading?.height && text === photo.getAttribute('alt')?.trim()) heading = rect;
    else if (PRICE.test(text)) price ??= rect;
    else parts.push({ node: n, text, rect });
  }
  if (!price || !heading?.height) return null;
  const start = Math.min(image.top, heading.top);
  const end = Math.max(image.bottom, heading.bottom);
  const values = { before: '', after: '' };
  let position: ProductPosition | undefined;
  for (const part of parts) {
    const middle = part.rect.top + part.rect.height / 2;
    // Inline metadata and the price can share a baseline.
    if (middle > price.bottom || (middle >= price.top && part.rect.left >= price.right)) continue;
    const place = middle < start ? 'before' : middle > end ? 'after' : null;
    if (!place) continue;
    if (label?.contains(part.node)) position = place;
    values[place] += ' ' + part.text;
  }
  return { ...values, position };
}

// A description can identify the subject, explain how to read a field
// or enumerate categories in a collection legend.
function formatDescription(text: string): boolean {
  const subject = /\b(?:advertisements?|adverts?|advertising)\b/i.test(text);
  const original = /\b(?:reproductions?|facsimiles?|vintage|historical|originals?)\b/i.test(text);
  const collection = /\b(?:archives?|collections?|prints?|artwork)\b/i.test(text);
  const field = /\b(?:labels?|fields?|lists?|badges?|captions?|categor(?:y|ies)|formats?|types?|medium|legend)\b/i.test(text);
  return (subject && (original || (field && collection))) ||
    (field && collection && /\bads\b/i.test(text)) ||
    (field && /\b(?:original (?:format|medium)|(?:type|format|medium) of (?:the )?original)\b/i.test(text));
}

// An accessible name or description explicitly belongs to this grid,
// including a legend that appears below it in reading order.
function gridDescription(list: Element): string {
  const parts = [list.getAttribute('aria-label')?.slice(0, 500) ?? ''];
  const root = list.getRootNode();
  if (root instanceof Document || root instanceof ShadowRoot) {
    for (const attr of ['aria-labelledby', 'aria-describedby']) {
      const ids = list.getAttribute(attr)?.trim().split(/\s+/, 4) ?? [];
      for (const id of ids) {
        const label = root.getElementById(id);
        if (label && !label.contains(list) && !list.contains(label)) parts.push(label.textContent?.slice(0, 500) ?? '');
      }
    }
  }
  return parts.join(' ').trim().slice(0, 500);
}

/** A collection menu can include thumbnails, starting prices and menu
 * buttons. Separate that from a preceding set of purchasable items. */
function collectionMenu(block: Element): boolean {
  const semantic = block.matches('nav,[role=navigation],ul,ol,[role=list]');
  if (!semantic && !block.matches('div,section')) return false;
  if (!block.querySelector('a[href]') ||
      block.querySelector('article,[role=article],table,[role=grid],form,iframe,video')) return false;
  const buttons = block.querySelectorAll('button,[role=button]');
  if (semantic && !block.querySelector('button:not([aria-expanded]),[role=button]:not([aria-expanded])') &&
      !PRICE.test((block.textContent ?? '').slice(0, 500))) return true;
  // Keep following a collection introduction across a local filter bar.
  // A lone thumbnail needs a named group or navigation landmark. Do
  // not cross a product heading, checkout action or general-purpose form.
  const links = block.querySelectorAll('a[href]');
  const navigation = block.matches('nav,[role=navigation]');
  if (links.length > 24 || buttons.length > 4 ||
      (links.length === 1 && !navigation && (!block.getAttribute('aria-label')?.trim() ||
        PRICE.test((block.textContent ?? '').slice(0, 500)))) ||
      (!navigation && block.querySelector('h1,h2,h3,h4,[role=heading]')) ||
      block.querySelector('input:not([type=search]),select,textarea') ||
      block.querySelectorAll('input[type=search]').length > 1) return false;
  return [...links].every(a => a instanceof HTMLAnchorElement && a.origin === location.origin) &&
    ![...links, ...buttons].some(a => CART.test((a.getAttribute('aria-label') ?? a.textContent ?? '').trim()));
}

/** A catalogue may omit optional metadata on every other product. In
 * that case require an explicit description of the items or their field,
 * local to this list. A shop heading or an isolated badge is insufficient. */
function describesOriginals(list: Element): boolean {
  if (formatDescription(gridDescription(list))) return true;
  // Use the beginning of this collection as the boundary. Controls and
  // counts change with filtering and have no consistent markup. A parent
  // article can wrap this list, but a preceding article is a separate item.
  const boundary = 'article,aside,footer,main,table,[role=article],[role=list],[role=grid],[role=listitem]';
  let current = list;
  let introduction = '';
  for (let i = 0; i < 16; i++) {
    const prev = current.previousElementSibling;
    if (!prev) {
      const parent = current.parentElement;
      if (!parent || parent === document.body || parent.matches('aside,footer,nav,table')) break;
      current = parent;
      continue;
    }
    current = prev;
    if (prev.matches('output,[role=status],script,style,template')) continue;
    if (collectionMenu(prev)) continue;
    if (!prev.matches('p,header,h1,h2,h3,h4,[role=heading]') &&
        (prev.matches(boundary) || prev.querySelector(boundary + ',a[href] img,iframe,video'))) break;
    if (!prev.getClientRects().length && getComputedStyle(prev).display !== 'contents') continue;
    const text = (prev as HTMLElement).innerText?.slice(0, 500) ?? '';
    if (formatDescription(text)) return true;
    // A heading or adjacent paragraphs can share the explanation.
    // Do not join a payment disclosure to an unrelated historical heading.
    const prose = prev.matches('p') && !/\b(?:paid|placements?|sponsored)\b/i.test(text);
    if ((prose || prev.matches('h1,h2,h3,h4,[role=heading]')) && introduction &&
        formatDescription(text + ' ' + introduction)) return true;
    introduction = prose ? (text + ' ' + introduction).trim().slice(0, 750) : '';
  }
  return false;
}

function printedField(el: Element, label: Element, peers: Element[]): boolean {
  const place = productFields(el, label)?.position;
  if (!place) return false;
  const own = label.textContent?.trim().toLowerCase();
  let alternatives = 0;
  let omitted = 0;
  for (const peer of peers.slice(0, 12)) {
    if (peer === el) continue;
    const field = productFields(peer)?.[place].trim().replace(/^[\p{So}\ufe0f\s]+/u, '').replace(/\s+/g, ' ').toLowerCase();
    if (field === '') omitted++;
    if (!field || field === own || field.length > 40 || RETAIL_BADGE.test(field)) continue;
    if (!/\p{L}/u.test(field) && !/^\d{4}(?:\s*[-–—/]\s*\d{2,4})?$/.test(field)) continue;
    if (++alternatives >= 2) return true;
  }
  return omitted >= 2 && own === 'advertisement' && describesOriginals(el.parentElement!);
}

/** A print's format or a work's creator can look like a disclosure. The
 * general field check counts distinct alternatives and uses CSS classes to
 * match positions. Compare the same element position on priced peers too.
 * Even a two-value field can be metadata, with one class per value. */
export function catalogueField(el: Element, label: Element, distinct: number): boolean {
  const list = el.parentElement;
  if (!list || shopCardAround(el) !== el) return false;
  if (distinct >= 2) return true;
  const path: number[] = [];
  for (let node = label; node !== el;) {
    const parent = node.parentElement;
    if (!parent || parent.childElementCount > 80 || path.length >= 12) return false;
    path.unshift([...parent.children].indexOf(node));
    node = parent;
  }
  if (!path.length) return false;
  const own = label.textContent?.trim().toLowerCase();
  const leading = !!own && productPrefix(el) === own;
  let alternatives = 0;
  let identical = 0;
  let compared = 0;
  const cards = cardsOf(list);
  for (const peer of cards) {
    if (peer === el) continue;
    compared++;
    let value = leading ? productPrefix(peer) : '';
    if (!value) {
      let other: Element | undefined = peer;
      for (const index of path) other = other?.children[index];
      if (!other || other.tagName !== label.tagName || other.childElementCount) continue;
      value = other.textContent?.trim().toLowerCase() ?? '';
      // Formats can follow the product link and include an edition
      // or a year. Avoid treating the checkout price as a peer value.
      if (value.length > 40 || PRICE.test(value) ||
          !(/\p{L}/u.test(value) || /^\d{4}$/.test(value))) continue;
    }
    if (value === own) { identical++; continue; }
    if (!value) continue;
    // A common merchandising badge on the organic items alone is not
    // enough evidence of a catalogue field. The other field vetoes stand.
    if (RETAIL_BADGE.test(value)) continue;
    if (++alternatives >= 2) return true;
  }
  // Identical status beside every checkout is not evidence that a specific
  // listing was promoted. The gate score can change with viewport position.
  // Ad information controls are assessed separately before this check.
  return (own === 'sponsored' && identical >= 3 && identical === compared && hasCartAction(el)) ||
    printedField(el, label, cards);
}

/** A "Sponsored" status among appeals to sponsor an individual. Some already
 * sponsored cards have a different action, so check the introduction as well. */
export function sponsorshipAppeal(el: Element): boolean {
  for (const a of el.querySelectorAll('a, button, [role=button]')) {
    if (/^(?:sponsor|adopt|donate)\b/i.test((a.textContent ?? '').trim())) return true;
  }
  // Individual profiles can show different monthly contributions and a
  // "Sponsored" status. Look for the other statuses even when the heading
  // has scrolled out or the profile has no donation button.
  const list = el.parentElement;
  if (list && list.childElementCount >= 3) {
    for (let i = 0; i < Math.min(48, list.childElementCount); i++) {
      const sibling = list.children[i]!;
      if (sibling === el || sibling.tagName !== el.tagName) continue;
      const status = sibling.querySelector('small, [role=status], span, strong');
      if (status && /^(?:needs? a home|awaiting (?:a sponsor|adoption)|available for (?:sponsorship|adoption)|not yet sponsored|unsponsored|looking for a sponsor)$/i.test(status.textContent?.trim() ?? '')) return true;
    }
  }
  // Keep the local heading and introduction together across filters,
  // sort controls and live result counts. Stop at the previous collection.
  let words = '';
  let group = list;
  for (let level = 0; group && level < 3; level++, group = group.parentElement) {
    let prev = group.previousElementSibling;
    for (let i = 0; prev && i < 8; i++, prev = prev.previousElementSibling) {
      // A filter bar can have its own heading or use buttons for sorting.
      // A collection of profiles or products still ends this search.
      if (prev.matches('nav, section, [role=navigation], [role=toolbar]') &&
          prev.querySelector('select, input, button, [role=button], [role=combobox], [role=searchbox]') &&
          !prev.querySelector('article, [role=article], ul, ol, [role=list], [role=listitem], table, [role=grid], a[href] img, h2 a[href], h3 a[href]')) continue;
      if (prev.matches('article, section, ul, ol, nav, footer, main, [role=list]') ||
          prev.querySelector('article, [role=listitem], h3 a[href]')) break;
      const heading = prev.matches('h1, h2, h3, h4, [role=heading]');
      if (heading || prev.matches('p, header')) {
        words = ((prev.textContent ?? '').trim().slice(0, 250) + ' ' + words).slice(0, 500);
        if (heading) break;
      }
    }
    if (words || prev || group.matches('main, body, article, section')) break;
  }
  if (/\b(?:rescue|sanctuary|wildlife|shelter|care for|orphans?|foster)\b/i.test(words) &&
      /\b(?:per (?:month|week|year)|monthly|meet |adopt|donate|pledge)/i.test((el as HTMLElement).innerText ?? el.textContent ?? '')) return true;
  return /^sponsor (?:an?|one|this)\b/i.test(words.trim()) || (/\bsponsored\b/i.test(words) && /\b(?:badge|donor|supporter|adopt|donation|pledge)\b/i.test(words));
}

/** A separately labelled range on a shop page. The entire row has to be a
 * series of priced products, with the same brand in the linked name of each.
 * Mixed rows and headings for just one shop item are not a paid range. */
export function sponsoredRange(unit: Element, label: Element): boolean {
  if (unit.childElementCount !== 2 || !unit.firstElementChild?.contains(label) || label.textContent?.trim().toLowerCase() !== 'sponsored') return false;
  const heading = unit.firstElementChild;
  const row = unit.lastElementChild!;
  if (row.childElementCount < 3 || row.childElementCount > 12 || !/^shop\b/i.test(heading.querySelector('a')?.textContent?.trim() ?? '') ||
      heading.querySelectorAll('a').length !== 1 || unit.querySelector('button, form, iframe, nav, audio, video')) return false;
  const prices = new Set<string>();
  let brand = '';
  for (const item of row.children) {
    const price = priceOf(item);
    const title = item.querySelector<HTMLAnchorElement>('h2 a[href], h3 a[href], h4 a[href], [role=heading] a[href]');
    if (!title || !/^https?:$/.test(title.protocol) ||
        [...item.querySelectorAll<HTMLAnchorElement>('a[href]')].some(link => link.href !== title.href)) return false;
    const name = title.textContent?.trim() ?? '';
    const first = name.split(/\s/)[0] ?? '';
    if (!price || !pictured(item) || !oneItem(item) || first.length < 3 || GIVING.test(item.textContent ?? '') ||
        (brand && first !== brand) || !heading.textContent?.includes(first)) return false;
    brand = first;
    prices.add(price);
  }
  return prices.size >= 3;
}

const CART = /^(?:add to (?:cart|basket|bag)|(?:agregar|añadir) al (?:carro|carrito)|adicionar ao carrinho)$/i;

/** A closed panel with its own heading can make a checkout row look like
 * a separate card. A matching picture and title identify a split product,
 * but cannot prove that the seller owns all the adjacent content. */
export function splitCheckout(card: Element, title: Element): boolean {
  const price = title.nextElementSibling;
  if (!price || title.querySelector('picture,img,iframe') || !priceOf(price)) return false;
  const heading = title.querySelector('h2,h3,h4');
  const link = heading?.closest('a[href]') ?? heading?.querySelector('a[href]');
  if (!(link instanceof HTMLAnchorElement) || !title.contains(link) || link.origin !== location.origin) return false;
  const photo = card.querySelector('a[href] img')?.closest('a');
  if (!photo || photo.href !== link.href) return false;
  return [...price.querySelectorAll('button,[role=button],input[type=submit]')].some(b =>
    CART.test((b instanceof HTMLInputElement ? b.value : b.textContent ?? '').trim()));
}

/** A short row of controls under the product, sometimes exactly 320x50.
 * It is not an independent banner. Let discovery consider the whole card. */
export function checkoutStrip(el: Element): boolean {
  if (el.matches('iframe, img, video, canvas, svg') || !el.querySelector('button,[role=button]')) return false;
  const buttons = el.querySelectorAll('button,[role=button]');
  return buttons.length === 1 && CART.test((buttons[0]!.textContent ?? '').trim()) &&
    !el.querySelector('iframe,img,picture,video,canvas,object,embed,a[href]') &&
    (el.textContent ?? '').trim().length < 90;
}
const DELIVERY = /(?:envío|llega (?:hoy|mañana)|retira (?:hoy|mañana)|shipping|delivery|pickup|frete|entrega)/i;
const SOLD = /\d[\d.,]*[km]?\+?\s*sold/i;
const APPEAL = /\b(?:apadrin|adopta|donar|donación|patrocinar|colabora|pledge|fundrais|classifieds?|clasificados?|contact (?:the )?seller|contactar (?:al )?vendedor)/i;

/** An explicit checkout action still identifies a product before its image or
 * link hydrates. A badge or a currency amount alone is insufficient. */
function checkoutPrice(el: Element, hasStockStatus = false): string | null {
  // Adjacent badge and product nodes concatenate in textContent. Keep the
  // boundary so "Sponsored" followed by a name is not a request to sponsor.
  const text = [...el.childNodes].slice(0, 80).map(productText).join(' ').slice(0, 3000).replace(/\s+/g, ' ');
  if ((!hasStockStatus && !DELIVERY.test(text)) || GIVING.test(text) || APPEAL.test(text) || !oneItem(el)) return null;
  const m = PRICE.exec(text);
  if (!m) return null;
  const actions = [...el.querySelectorAll('button, [role=button]')].filter(a => CART.test((a.textContent ?? '').trim()));
  if (actions.length !== 1) return null;
  return (m[1] ?? m[2] ?? '').replace(/\D/g, '') || null;
}

/** Additional narrow evidence for a shop badge. Keep the normal gate vetoes,
 * including field-value checks and the requirement for an ad verdict. */
export function retailOffer(el: Element, label: Element, word: string): boolean {
  const list = el.parentElement;
  if (!list || list.childElementCount < 5 || list.childElementCount > 400 ||
      !/^(?:ad|sponsored|patrocinado)$/i.test(word) || label.textContent?.trim().toLowerCase() !== word ||
      label.childElementCount || label.closest('h1,h2,h3,h4,h5,h6,[role=heading]') ||
      !el.contains(label) || el.querySelector('iframe, video, form, input, nav, table') ||
      sponsorshipAppeal(el)) return false;
  const intro = list.previousElementSibling;
  if (intro?.matches('h1,h2,h3,h4,p,[role=heading]') && APPEAL.test((intro.textContent ?? '').slice(0, 250))) return false;
  const own = (el.textContent ?? '').slice(0, 3000);
  const plain = (e: Element) => ![...e.querySelectorAll('div,span,p,small,b,strong')].some(n =>
    !n.childElementCount && n.textContent?.trim().toLowerCase() === word);
  if (!GIVING.test(own) && !APPEAL.test(own) && /free\s*with (?:any |a )?purchase/i.test(own) &&
      SOLD.test(own) && pictured(el) && oneItem(el) && el.querySelectorAll('a[href]').length === 1) {
    // A gift can be the only paid item still on screen. Require at least
    // two ordinary priced products reporting both sales and fulfilment.
    let regular = 0;
    for (const c of cardsOf(list)) {
      const text = (c.textContent ?? '').slice(0, 3000);
      if (SOLD.test(text) && DELIVERY.test(text) && plain(c) && ++regular >= 2) return true;
    }
    return false;
  }
  if (!checkoutPrice(el)) return false;
  const b = box(el);
  if (b.w < 100 || b.h < 100) return false;
  const alike = [...list.children].slice(0, 60).filter(c => c.tagName === el.tagName && Math.abs(box(c).w - b.w) < 24 && box(c).h >= 100);
  const prices = new Set<string>();
  let plainCount = 0, products = 0, pictures = 0;
  for (const c of alike) {
    const price = checkoutPrice(c);
    if (!price) continue;
    prices.add(price);
    products++;
    if (pictured(c)) pictures++;
    if (plain(c)) plainCount++;
  }
  return products >= 4 && products >= 0.6 * alike.length && prices.size >= 3 && pictures >= 4 && plainCount >= 2;
}

// After the first slide collapses its badge no longer has a layout box.
// Only reuse a measurement for the very same nodes in that hidden peer.
const visibleCheckout = new WeakMap<Element, { list: Element; word: Element; cart: Element }>();

/** A small strip of products from one brand, each with its own checkout
 * disclosure. Establish commercial context independently on every slide.
 * This does not grant the strip itself permission to hide. */
export function checkoutStripBadge(el: Element, label: Element): boolean {
  const list = el.parentElement;
  if (!list || list.childElementCount < 2 || list.childElementCount > 4 ||
      !el.matches('[role=group]') || label.textContent?.trim().toLowerCase() !== 'sponsored' ||
      !el.contains(label) || label.childElementCount || sponsorshipAppeal(el)) return false;
  let brand = '';
  const prices = new Set<string>();
  const links = new Set<string>();
  for (const item of list.children) {
    if (item.shadowRoot || !item.matches('[role=group]') || !hasCartAction(item) || !oneItem(item) ||
        item.querySelector('input, select, textarea, summary, [contenteditable], [aria-live], [aria-controls], [aria-haspopup], [role]:not([role=img],[role=presentation],[role=none]), [tabindex]:not(a,button), audio, video') ||
        item.querySelectorAll('button').length !== 1 || item.querySelectorAll('img').length !== 1) return false;
    const cart = item.querySelector('button')!;
    const row = cart.parentElement;
    const badge = cart.nextElementSibling;
    const dest = item.querySelector('a[href]');
    if (!(dest instanceof HTMLAnchorElement) || !/^https?:$/.test(dest.protocol)) return false;
    const price = priceOf(item);
    const title = dest.textContent?.trim().replace(/\s+/g, ' ') ?? '';
    const name = title.split(' ');
    // Check the text that actually discloses each placement. A visible
    // wrapper can contain a transparent or hidden template badge.
    const action = cart.getAttribute('aria-label')?.trim();
    if (!badge || cart.hasAttribute('aria-labelledby') || (action && !CART.test(action))) return false;
    let word = badge;
    for (let depth = 0; depth < 8 && word.childElementCount === 1; depth++) word = word.firstElementChild!;
    if (word.childElementCount || word.textContent?.trim().toLowerCase() !== 'sponsored') return false;
    if (item !== el && item.matches('[data-winnow=hide],[data-winnow=hold]')) {
      const seen = visibleCheckout.get(item);
      if (seen?.list !== list || seen.word !== word || seen.cart !== cart) return false;
    } else {
      const size = box(word);
      if (!shown(word) || !shown(cart) || size.w < 2 || size.h < 2) {
        visibleCheckout.delete(item);
        return false;
      }
      visibleCheckout.set(item, {list, word, cart});
    }
    if (!row || row.childElementCount !== 2 || badge.textContent?.trim().toLowerCase() !== 'sponsored' ||
        (item === el && !badge.contains(label)) || badge.matches('a,button') || dest.contains(cart) ||
        dest.origin !== location.origin || !price || name.length < 2 || name[0]!.length < 3 ||
        (brand && brand !== name[0]) ||
        GIVING.test(item.textContent ?? '') || APPEAL.test(item.textContent ?? '')) return false;
    // Reject loose content outside the purchase details. A notice,
    // unrelated control or a separate host must never go with a checkout.
    let block: Element = row;
    while (block.parentElement && block.parentElement !== item && block.parentElement.childElementCount === 1)
      block = block.parentElement;
    const details = block.previousElementSibling;
    if (!details || !details.contains(dest) || !details.contains(item.querySelector('img')) ||
        !PRICE.test(details.textContent ?? '') || !/\bout of 5 stars\b/i.test(details.textContent ?? '') ||
        !block.parentElement || block.parentElement.childElementCount !== 2) return false;
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let budget = 150;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (--budget < 0) return false;
      if (n instanceof Element && (n.shadowRoot || n.localName.includes('-') || n.matches('aside, nav, article, footer, section, [onclick]:not(a,button)'))) return false;
      if (n.nodeType !== Node.TEXT_NODE || cart.contains(n) || badge.contains(n) || dest.contains(n)) continue;
      const line = n.textContent?.trim().replace(/\s+/g, ' ');
      if (!line) continue;
      if (!details.contains(n)) return false;
      // The title may be repeated outside the link. Otherwise admit
      // only price, review and offer metadata, never free-standing copy.
      if (title.includes(line)) continue;
      if (/^[\d.,()£$€%+\s–-]+$/.test(line) ||
          /^(?:[\d.,]+ out of 5 stars(?:\s*;|,)?(?:\s*[\d,]+ reviews?)?|[\d,]+ reviews?|\+?\d+ offers?)$/i.test(line)) continue;
      if (/^up to [$£€]?\d+%? off(?: with qualifier)?(?:: code [a-z\d-]{2,18})?$/i.test(line)) continue;
      return false;
    }
    prices.add(price);
    links.add(dest.pathname);
    brand = name[0]!;
  }
  return prices.size >= 2 && links.size === list.childElementCount;
}
