/**
 * The label gate (round 6): is this word a disclosure FOR THIS UNIT?
 *
 * Three rounds of hand rules each passed the developer's own pages and failed on the next
 * reviewer's: a highlighted query word in a search result, a dictionary entry around an ad
 * frame, a status chip on a league row, "Ad" as the Turkish word for a name. The question is
 * now answered by a small tree model trained on that distribution: label-bearing units from
 * thousands of ad-free pages (every one a negative by construction) against teacher-labelled
 * units from ad-carrying sites. The placement facts that used to pass a unit on their own
 * (an iframe inside, half the links off-site, a slot-like class name) are inputs here, never
 * passes. A few absolute guards stay in front of it (placement.ts `labelVeto`).
 *
 * `gateFeatures` runs in the page (it needs the DOM); the weights ship inside the content
 * script. Nothing is fetched and nothing comes from a filter list.
 */
import { box, inNavigation, isAdShaped, isOffsite, linkHost } from './dom.ts';
import { adjacentCaption, bannerPicture, widePicture } from './furniture.ts';
import { placementFeatures, leavesSite } from './placement.ts';
import { isRepeatedItem, knownLabels } from './units.ts';
import type { LabelInfo } from '../shared/types.ts';
import { LABEL_WORDS } from '../shared/labels.ts';
import { GATE_NAMES } from '../shared/gateNames.ts';
export { GATE_NAMES, GATE_VERSION } from '../shared/gateNames.ts';

const HEAD = 'h1, h2, h3, h4, h5, h6, [role=heading]';
const HIGHLIGHT = /^(EM|B|STRONG|MARK|I|U)$/;
const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const textOf = (el: Element) => norm(el instanceof HTMLElement ? el.innerText : el.textContent);
const CJK = /[぀-ヿ㐀-鿿가-힯]/g;
const weight = (s: string) => s.length + 2 * (s.match(CJK) ?? []).length;

/** Language codes as small integers (0 = unknown). */
const LANGS = ['', 'en', 'de', 'fr', 'es', 'pt', 'it', 'nl', 'pl', 'sv', 'da', 'no', 'nb', 'fi', 'cs', 'sk', 'tr', 'ru', 'uk', 'ja', 'zh', 'ko', 'ar', 'he', 'hu', 'ro', 'el', 'id', 'vi', 'th'];
const langId = (l: string | null | undefined) => {
  const i = LANGS.indexOf((l ?? '').toLowerCase().split(/[-_]/)[0] ?? '');
  return i < 0 ? LANGS.length : i;
};

/** The language a label word belongs to (rough, by script and spelling; '' = several). */
export function wordLang(w: string): string {
  if (/[぀-ヿ]/.test(w) || w === 'pr' || /広告/.test(w)) return 'ja';
  if (/[가-힯]/.test(w)) return 'ko';
  if (/[一-鿿]/.test(w)) return 'zh';
  if (/[؀-ۿ]/.test(w)) return 'ar';
  if (/[Ѐ-ӿ]/.test(w)) return 'ru';
  if (/^(anzeige|anzeigen|gesponsert|werbung|werbeanzeige|gesponserte?r? inhalte?)$/.test(w)) return 'de';
  if (/^(publicit|sponsoris|contenus? (sponsoris|partenaire)|annonces?$|publi-|publir)/.test(w)) return 'fr';
  if (/^(publicidad|patrocinad|anuncios?$|contenido|publirreportaje)/.test(w)) return 'es';
  if (/^(publicidade|conteúdo|publieditorial)/.test(w)) return 'pt';
  if (/^(pubblicit|sponsorizzat|annunci|contenut|pubbliredaz|informazione)/.test(w)) return 'it';
  if (/^(advertentie|gesponsord|partnerbijdrage|partnercontent)/.test(w)) return 'nl';
  if (/^(sponsorowan|materiał|materiały|artykuł|treść|współpraca|wpis|reklama$)/.test(w)) return 'pl';
  if (/^(sponsrad|sponsrat|betalt|annons$)/.test(w)) return 'sv';
  if (/^(sponsoreret|reklame$)/.test(w)) return 'da';
  if (/^(sponset|annonse$)/.test(w)) return 'no';
  if (/^(sponsoroitu|mainos)/.test(w)) return 'fi';
  if (/^(sponzorov)/.test(w)) return 'cs';
  if (/^(sponsorlu|reklam$)/.test(w)) return 'tr';
  if (/^(publireportage)/.test(w)) return '';
  return 'en';
}

const wordId = (w: string) => {
  const i = LABEL_WORDS.indexOf(w);
  if (i >= 0) return i;
  // A phrase that starts with a known word ("sponsored by acme").
  const first = w.split(' ')[0] ?? '';
  const j = LABEL_WORDS.indexOf(first);
  return j >= 0 ? j : LABEL_WORDS.length;
};

const TAGS = ['DIV', 'LI', 'ARTICLE', 'SECTION', 'A', 'TR', 'TD', 'DD', 'ASIDE', 'IFRAME', 'SPAN', 'P', 'FIGURE', 'INS', 'TABLE', 'UL', 'HEADER', 'FOOTER', 'MAIN'];
const tagId = (t: string) => {
  const i = TAGS.indexOf(t);
  return i < 0 ? TAGS.length : i;
};
const SOURCES = ['own', 'pseudo', 'aria', 'caption', 'heading'];

const CLICK = /[?&](?:url|u|dest|destination|redirect|redir|r|to|target|adurl|ad_url|clickurl|rd|lp)=https?%3a|[?&](?:url|u|dest|destination|redirect|redir|to|target|adurl|rd)=https?:|\/(?:click|clk|aclk|adclick|track|tracking|redirect|redir|out|go|sp\/track)\b/i;

/** Font size, weight and badge styling of the label (or its two nearest ancestors). */
function style(label: Element, unit: Element): { font: number; weight: number; bg: number; radius: number; upper: number } {
  const cs = getComputedStyle(label);
  const font = parseFloat(cs.fontSize) || 16;
  let bg = 0;
  let radius = 0;
  const ubg = getComputedStyle(unit).backgroundColor;
  for (let e: Element | null = label, i = 0; e && e !== unit && i < 3; e = e.parentElement, i++) {
    const s = i === 0 ? cs : getComputedStyle(e);
    if (s.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(s.backgroundColor) && s.backgroundColor !== ubg) bg = 1;
    if ((parseFloat(s.borderTopLeftRadius) || 0) > 0 || (s.borderTopWidth !== '0px' && s.borderTopStyle !== 'none')) radius = 1;
  }
  // The unit's usual text size: the median of up to 24 text-bearing elements.
  const sizes: number[] = [];
  const walker = document.createTreeWalker(unit, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t && sizes.length < 24; t = walker.nextNode()) {
    if (!norm(t.nodeValue) || !t.parentElement || label.contains(t)) continue;
    sizes.push(parseFloat(getComputedStyle(t.parentElement).fontSize) || 16);
  }
  sizes.sort((a, b) => a - b);
  const med = sizes.length ? sizes[Math.floor(sizes.length / 2)]! : font;
  return { font: font / Math.max(1, med), weight: parseInt(cs.fontWeight, 10) || 400, bg, radius, upper: cs.textTransform === 'uppercase' ? 1 : 0 };
}

/** The smallest block around the label that is an item of its own (a card with a link or a picture). */
function ownerItem(label: Element, unit: Element): Element {
  for (let e: Element | null = label.parentElement; e && e !== unit; e = e.parentElement) {
    const b = box(e);
    if (b.w >= 100 && b.h >= 40 && (e.matches('a[href], img, iframe') || e.querySelector('a[href], img, picture, iframe, video'))) return e;
  }
  return unit;
}

let pageCache: { at: number; url: string; v: Record<string, number> } | null = null;
function pageFacts(): Record<string, number> {
  const now = performance.now();
  if (pageCache && pageCache.url === location.href && now - pageCache.at < 3000) return pageCache.v;
  const frames = document.getElementsByTagName('iframe');
  let off = 0;
  for (let i = 0; i < Math.min(frames.length, 80); i++) {
    const h = linkHost(frames[i]!.getAttribute('src'));
    if (h && isOffsite(h)) off++;
  }
  const q = new URLSearchParams(location.search);
  const v = {
    p_iframes: Math.min(80, frames.length),
    p_offsiteFrames: off,
    p_elements: Math.log10(1 + document.getElementsByTagName('*').length),
    p_search: [...q.keys()].some((k) => /^(q|query|search|p|k|keyword|keywords|text|term|s|wd|search_query|field-keywords)$/i.test(k)) || /\/search\b/i.test(location.pathname) ? 1 : 0,
  };
  pageCache = { at: now, url: location.href, v };
  return v;
}

function decoded(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' ')).toLowerCase();
  } catch {
    return s.toLowerCase();
  }
}

/**
 * Features of one (label, unit) pair. `label` is the label element, or null when the label is
 * an attribute of the unit itself or a caption/heading outside it.
 */
/** Values the guards need that are not model inputs, keyed by the returned feature vector. */
export const gateExtras = new WeakMap<number[], { fieldDistinct: number; splitBanner: boolean; displaySlot: boolean }>();

// The outer box includes its caption and gutters. An off-site banner can fill
// a responsive slot even when the outer box has no standard dimensions. A notice
// or classified listing has text, a headline or multiple links beyond the caption.
function pictureSlot(unit: Element, label: Element | null, links: Element[], off: number, text: string): boolean {
  if (!label || links.length !== 1 || off !== 1 || text !== textOf(label) || !text || label.closest('a')) return false;
  return bannerImage(unit, links[0]!);
}

function touches(caption: Element, picture: Element): boolean {
  const c = box(caption);
  // An inline link can have only a line-height box at the baseline of
  // its much taller image. The caption must touch the picture itself.
  const b = box(picture);
  const gap = b.y - c.y - c.h;
  return c.h > 0 && gap >= -4 && gap <= 24 && c.x < b.x + b.w && c.x + c.w > b.x;
}

function bannerImage(unit: Element, link: Element): boolean {
  const pictures = unit.querySelectorAll('img');
  const picture = pictures[0];
  if (!picture || pictures.length !== 1 || !link.contains(picture) || unit.querySelector('h1,h2,h3,h4,h5,h6,button,input,video,iframe')) return false;
  return bannerSize(unit, picture);
}

function bannerSize(unit: Element, picture: Element): boolean {
  const b = box(picture);
  const area = unit.getBoundingClientRect();
  return widePicture(b) && b.w * b.h >= 0.45 * area.width * area.height;
}

export function gateFeatures(unit: Element, label: Element | null, info: LabelInfo, vetoed: string | null, disclosure?: Element | null, recheckPicture = false): number[] {
  const ub = box(unit);
  const links = [...unit.querySelectorAll('a[href]')].slice(0, 60);
  // A split banner keeps the caption directly above it. Only join the
  // layout measurements for a single, self-contained off-site offer.
  const caption = disclosure && !label && info.source === 'caption' && info.strength === 'strong' && unit.matches('a[href]') && adjacentCaption(unit);
  const image = caption && disclosure === caption && isOffsite(linkHost(unit.getAttribute('href'))) && bannerPicture(unit);
  // A display rectangle can carry a literal ad caption just like a wide
  // banner. Use the picture's box even when its link is an inline text line.
  const displaySlot = !!image && touches(caption, image) && (bannerSize(unit, image) ||
    (info.text === 'advertisement' && isAdShaped(box(image))));
  // A responsive picture can shrink below a standard slot size. Measure
  // its own link under a literal disclosure, without assigning the ad-size
  // feature or transferring the old card's decision.
  const separate = displaySlot || (!!image && touches(caption, image) && box(image).w >= 150 &&
    ((info.text === 'advertisement' && box(image).h >= 60) || (recheckPicture && box(image).h >= 80)));
  if (separate) {
    label = caption;
    links.push(unit);
    const cb = box(caption);
    const picture = box(image);
    // The label area and centre below are relative to the complete
    // placement. Use the union on both axes. A grid caption can span
    // the column while its linked picture is inset or aligned to one edge.
    ub.y = Math.min(picture.y, cb.y);
    ub.h = Math.max(picture.y + picture.h, cb.y + cb.h) - ub.y;
    ub.x = Math.min(picture.x, cb.x);
    ub.w = Math.max(picture.x + picture.w, cb.x + cb.w) - ub.x;
  }
  const vw = Math.max(1, innerWidth);
  const vh = Math.max(1, innerHeight);
  const word = info.text.toLowerCase();
  const wl = wordLang(word);
  const pageLang = (document.documentElement.lang || '').toLowerCase();
  const lb = label ? box(label) : null;
  const labelText = label ? norm(label.textContent) : '';
  const a = label?.closest('a[href]') ?? null;
  const h = label?.closest(HEAD) ?? null;
  let block: Element | null = label;
  while (block && block !== unit && !/^(block|flex|grid|list-item|table-cell|flow-root)$/.test(getComputedStyle(block).display)) block = block.parentElement;
  const st = label && label !== unit ? style(label, unit) : { font: 1, weight: 400, bg: 0, radius: 0, upper: 0 };
  let off = 0;
  let track = 0;
  const hosts = new Set<string>();
  const pages = new Set<string>();
  for (const x of links) {
    const href = x.getAttribute('href') ?? '';
    if (leavesSite(x)) {
      off++;
      hosts.add(linkHost(href));
    } else {
      try {
        pages.add(new URL(href, location.href).pathname);
      } catch {
        /* skip */
      }
    }
    if (CLICK.test(href)) track++;
  }
  const frame = unit.matches('iframe') ? unit : unit.querySelector('iframe');
  const fb = frame ? box(frame) : null;
  const text = separate ? norm(textOf(caption) + ' ' + textOf(unit)) : textOf(unit);
  const owner = label && !separate ? ownerItem(label, unit) : unit;
  const ob = owner === unit ? ub : box(owner);
  const q = decoded(location.search + ' ' + location.hash);
  let sameWord = 0;
  for (const l of knownLabels()) if (norm(l.textContent).toLowerCase() === word && ++sameWord >= 200) break;
  const pl = placementFeatures(unit, separate ? null : label);
  const pf = pageFacts();
  const x: Record<string, number> = {
    g_src: SOURCES.indexOf(info.source),
    g_strong: info.strength === 'strong' ? 1 : 0,
    g_word: wordId(word),
    g_wordLang: langId(wl),
    g_pageLang: langId(pageLang),
    g_langMatch: !wl ? -1 : !pageLang ? -2 : pageLang.startsWith(wl) ? 1 : 0,
    g_labelLen: word.length,
    g_labelUpper: labelText && labelText === labelText.toUpperCase() && /\p{Lu}/u.test(labelText) ? 1 : 0,
    g_attr: label ? 0 : 1,
    g_elTextRatio: labelText ? Math.min(1, word.length / Math.max(1, labelText.length)) : 1,
    g_blockExtra: block && label ? Math.min(1000, weight(textOf(block)) - weight(labelText)) : -1,
    g_inLink: a ? 1 : 0,
    g_linkLeaves: a ? (leavesSite(a) ? 1 : 0) : -1,
    g_linkExtra: a ? Math.min(300, textOf(a).length - labelText.length) : -1,
    g_linkTrack: a ? (CLICK.test(a.getAttribute('href') ?? '') ? 1 : 0) : -1,
    g_inHeading: h ? 1 : 0,
    g_headingExtra: h ? Math.min(300, textOf(h).length - labelText.length) : -1,
    g_highlight: label && (HIGHLIGHT.test(label.tagName) || (label.parentElement && HIGHLIGHT.test(label.parentElement.tagName))) ? 1 : 0,
    g_inQuery: word.length >= 2 && q.includes(word) ? 1 : 0,
    g_inTitle: document.title.toLowerCase().includes(word) ? 1 : 0,
    g_inPath: decoded(location.pathname).includes(word) ? 1 : 0,
    g_font: st.font,
    g_fontWeight: st.weight,
    g_badgeBg: st.bg,
    g_badgeBox: st.radius,
    g_upperCss: st.upper,
    g_labelArea: lb ? (lb.w * lb.h) / Math.max(1, ub.w * ub.h) : 0,
    g_relX: lb ? (lb.x + lb.w / 2 - ub.x) / Math.max(1, ub.w) : -1,
    g_relY: lb ? (lb.y + lb.h / 2 - ub.y) / Math.max(1, ub.h) : -1,
    g_vetoed: vetoed ? 1 : 0,
    g_sameWordOnPage: sameWord,
    g_inNav: label && inNavigation(label) ? 1 : 0,
    u_tag: tagId(unit.tagName),
    u_inTable: unit.closest('table, [role=table], [role=grid]') ? 1 : 0,
    u_inDl: unit.closest('dl') || label?.closest('dd, dt') ? 1 : 0,
    u_inLi: unit.closest('li') ? 1 : 0,
    u_inAside: unit.closest('aside, [role=complementary]') ? 1 : 0,
    u_inFooter: unit.closest('footer, [role=contentinfo]') ? 1 : 0,
    u_inHeader: unit.closest('header, [role=banner]') ? 1 : 0,
    u_inMain: unit.closest('main, [role=main], article') ? 1 : 0,
    u_w: ub.w / vw,
    u_h: ub.h / vh,
    u_area: (ub.w * ub.h) / (vw * vh),
    u_adSize: isAdShaped(ub) || displaySlot || pictureSlot(unit, label, links, off, text) ? 1 : 0,
    u_textLen: Math.min(5000, text.length),
    u_links: links.length,
    u_offHosts: hosts.size,
    u_sitePages: pages.size,
    u_trackShare: links.length ? track / links.length : 0,
    u_images: Math.min(40, unit.querySelectorAll('img, picture, svg image').length),
    u_frameShare: fb ? Math.min(1, (fb.w * fb.h) / Math.max(1, ub.w * ub.h)) : 0,
    u_frameOff: frame ? (isOffsite(linkHost(frame.getAttribute('src'))) ? 1 : frame.getAttribute('src') ? 0 : 2) : -1,
    u_frameTitled: frame ? (norm(frame.getAttribute('title') || frame.getAttribute('aria-label')).length ? 1 : 0) : -1,
    u_media: unit.querySelector('video, audio, canvas, embed, object') ? 1 : 0,
    u_headings: Math.min(20, unit.querySelectorAll(HEAD).length),
    u_paras: Math.min(20, [...unit.querySelectorAll('p, dd, blockquote')].slice(0, 40).filter((p) => norm(p.textContent).length >= 80).length),
    u_avatar: [...unit.querySelectorAll('img')].slice(0, 10).some((i) => {
      const b = box(i);
      return b.w >= 16 && b.w <= 80 && Math.abs(b.w - b.h) <= 4 && parseFloat(getComputedStyle(i).borderTopLeftRadius) >= b.w / 3;
    })
      ? 1
      : 0,
    u_version: /(^|\s)v?\d+\.\d+(\.\d+)?\b/.test(text.slice(0, 120)) ? 1 : 0,
    u_date: /\b(19|20)\d\d[-/.]\d\d?[-/.]\d\d?\b|\b\d\d?[-/.]\d\d?[-/.](19|20)\d\d\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2},? (19|20)\d\d\b/i.test(text.slice(0, 300)) ? 1 : 0,
    u_buttons: Math.min(20, unit.querySelectorAll('button, [role=button]').length),
    u_inputs: Math.min(20, unit.querySelectorAll('input:not([type=hidden]), select, textarea').length),
    u_repeated: isRepeatedItem(unit, ub) ? 1 : 0,
    u_ownerShare: (ob.w * ob.h) / Math.max(1, ub.w * ub.h),
    ...pl,
    ...pf,
  };
  const out = GATE_NAMES.map((n) => x[n] ?? 0);
  gateExtras.set(out, { fieldDistinct: pl.pl_fieldDistinct ?? 0, splitBanner: separate, displaySlot });
  return out;
}

