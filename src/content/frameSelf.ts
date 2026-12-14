/**
 * Round 7: a child frame describes itself.
 *
 * The page sees a cross-origin frame only from outside (its size, title and address). Winnow's
 * content script runs in every frame, so the frame can say what is inside it: whether one
 * click-through covers it, where its clicks go, whether it shows the small "why this ad" icon
 * in a corner, and whether it holds controls that mark a widget (a map, a player, a form, a
 * chart). The description is a few counts and yes/no facts. It goes to the service worker
 * under a random token; the frame then tells its parent window that token, and the parent's
 * content script asks the service worker for the report (merged over nested frames). The page
 * can see the token but can't make or change a report. Nothing leaves the browser.
 *
 * No hiding happens here. A frame reports a few times while it loads. A
 * previously rendered offer which loses its layout watches for publisher
 * links and controls replacing it. A collapsed container can relay a
 * nested keep signal. A paused or excluded page does not start reporting.
 */
import { sameSite } from '../shared/patterns.ts';
import { AD_INFO_NAME } from '../shared/labels.ts';
import { selfWidget } from '../shared/frameSelf.ts';
import type { ContentToSw, FrameSelf } from '../shared/types.ts';
import { redirectTarget } from '../shared/urls.ts';
import { FORM_CONTROL } from './dom.ts';
import { listenForPlayer } from './playerTask.ts';
import { disclosedOffer } from './disclosedOffer.ts';

const MSG = '__winnowFrame';
const PLAYER = 'video[controls], audio[controls]';
const ACTION = 'button,[role=button],summary,[role=switch]';
// Polls and booking widgets can expose their fields entirely through ARIA.
// Count the controls without reading their values or selected answers.
const FRAME_FIELDS = `${FORM_CONTROL},[role~=radio i],[role~=checkbox i],[role~=listbox i],[role~=combobox i],[role~=textbox i],[role~=searchbox i],[role~=spinbutton i],[role~=slider i]`;
const WATCH_TARGETS = `a[href],area[href],${FRAME_FIELDS},${PLAYER},${ACTION}`;
type Replacement = 'publisher' | 'form' | 'player' | 'independent';
function replacement(s?: FrameSelf): Replacement | undefined {
  if (s?.linksSite) return 'publisher';
  if (s?.inputs) return 'form';
  if (s?.playerCtl) return 'player';
  if (s?.independentContent) return 'independent';
  return undefined;
}

// Only a previously established single creative can enter this path.
// A player may be a temporary segment. Never revisit a form or publisher
// link after the timed reports, even if its controls later disappear.
function canRotate(reason?: Replacement): boolean {
  return reason === 'independent' || reason === 'player';
}

function offerReported(s: FrameSelf): boolean {
  return !replacement(s) && !selfWidget(s) && !s.loadingContent &&
    !!(s.linksThird || s.linksRedirect || s.staticOffer || s.staticBanner || s.disclosedOffer || (s.cta && s.infoIcon));
}
/** Report times after start (ms): creatives often render a second or more after the frame loads. */
const REPORT_AT = [0, 1200, 3500, 8000];
/** A report younger than this is marked early: a slow widget looks like a bare creative at first. */
export const FRAME_SETTLED_MS = 1100;
/** A loaded frame is looked at this often until two looks in a row find the same (G4). */
const QUIET_LOOK_MS = 200;

const CTA =
  /^(?:shop(?: now)?|buy(?: now)?|order now|book now|learn more|read more|see more|find out more|discover(?: more)?|get (?:it|started|offer|the deal|a quote)|try (?:it|now|free)|download|install|sign up|apply now|play now|watch now|explore|view (?:offer|deal|more)|call now|get directions|jetzt\b.*|mehr erfahren|zum angebot|hier kaufen|kaufen|bestellen|entdecken|en savoir plus|découvrir|acheter|commander|j['’]en profite|comprar(?: ahora)?|descubre(?: más)?|ver (?:más|oferta)|saber más|más información|scopri(?: di più)?|acquista(?: ora)?|compra ora|meer (?:info|informatie)|bekijk|nu kopen|sprawdź|zobacz|kup teraz|köp nu|läs mer|kjøp|les mer|lue lisää|подробнее|купить|今すぐ.*|詳しく.*|購入|자세히.*|立即.*|了解更多|mua ngay|xem thêm|saiba mais|compre já)[\s!.›»>→]*$/i;
const CLOSE = /^(?:[×✕✖xX]|close|dismiss|hide|report|schließen|fermer|cerrar|chiudi|sluiten|zamknij)$/i;
const ZOOM = /zoom|vergrößern|verkleinern|agrandir|réduire|acercar|alejar|ingrandisci|riduci|inzoomen|uitzoomen/i;
const PLAY = /^(?:play|pause|abspielen|pausieren|lecture|reproducir|pausa|riproduci|afspelen|odtwórz)\b/i;
const MEDIA = 'img, picture, canvas, video, svg, iframe, embed, object';

function topHost(): string {
  try {
    const anc = location.ancestorOrigins;
    const o = anc && anc.length ? anc[anc.length - 1] : '';
    return o ? new URL(o).hostname : '';
  } catch {
    return '';
  }
}

function parentOrigin(): string {
  try {
    const anc = location.ancestorOrigins;
    return anc && anc.length ? anc[0] : '';
  } catch {
    return '';
  }
}

function visible(el: Element, r: DOMRect): boolean {
  if (r.width < 2 || r.height < 2) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
}

function inCorner(r: DOMRect, vw: number, vh: number, near = 36): boolean {
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  return (cx <= near || cx >= vw - near) && (cy <= near || cy >= vh - near);
}

/** A long opaque token in the query (a click id), or an encoded destination URL. */
function redirectShaped(u: URL): boolean {
  if (redirectTarget(u)) return true;
  for (const [, v] of u.searchParams) if (v.length >= 40 && /^[A-Za-z0-9_.~%=-]+$/.test(v)) return true;
  return u.pathname.length >= 60 && /[A-Za-z0-9_-]{40,}/.test(u.pathname);
}

function serviceLink(link: Element, text: string): boolean {
  return link.matches('[rel~="privacy-policy" i], [rel~="terms-of-service" i]') ||
    [text, link.getAttribute('aria-label'), link.getAttribute('title')].some(name => name &&
      /^(?:(?:(?:manage|change|edit) (?:your )?|your )?(?:privacy|cookies?|consent|preferences)(?: (?:policy|choices|options|settings|preferences|controls|notice|matters))?|terms(?: of (?:use|service))?|ad ?choices|why this ad\??)$/i.test(
        name.trim().replace(/\s+/g, ' ')));
}

// Use only evidence available even under display:none. Never send the
// destinations or the names of the links or actions to the parent.
const PITCH = /(?:[£€$¥]\s*\d|\d\s*%[\s-]*off\b|\b(?:buy|shop|order|book) now\b|\b(?:sponsored|advertisement|promoted)\b)/i;
function independentContent(body: HTMLElement): boolean {
  const links = body.querySelectorAll('a[href],area[href]');
  const actions = body.querySelectorAll(ACTION);
  if ((!links.length && !actions.length) || links.length > 100 || actions.length > 100) return false;
  let pitch = false;
  for (const el of actions) {
    if (el.closest('a[href],[hidden],[aria-hidden=true],[disabled]')) continue;
    const name = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim();
    if (CTA.test(name) || PITCH.test(name)) { pitch = true; continue; }
    if (/\p{L}/u.test(name) && !CLOSE.test(name) && !AD_INFO_NAME.test(name)) return true;
  }
  // A distinct named control must survive even when the next element
  // links to a sale. A sales action alone is not editorial evidence.
  if (pitch) return false;
  let local = false;
  let destination = '';
  const articles = new Set<string>();
  const headlines = new Set<string>();
  for (const link of links) {
    const title = (link.textContent?.trim() || link.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ');
    if (serviceLink(link, title)) continue;
    let u: URL;
    try { u = new URL(link.getAttribute('href')!, document.baseURI); } catch { return false; }
    if (!/^https?:$/.test(u.protocol) || redirectShaped(u) || CTA.test(title) || PITCH.test(title) ||
        link.matches('[rel~="sponsored" i],[download]')) return false;
    if (sameSite(u.hostname, location.hostname)) {
      if (u.pathname !== location.pathname && /\p{L}/u.test(title)) local = true;
      continue;
    }
    // A feed may be hosted separately from the publication. Look for
    // independent headlines to several paths on one publication, never
    // repeated links to an offer or its tracking variants.
    if ((destination && !sameSite(destination, u.hostname)) || title.length < 12 ||
        title.split(/\s+/).length < 3 || /^(?:buy|shop|order|book)\s/i.test(title)) return false;
    destination = u.hostname;
    articles.add(u.pathname);
    headlines.add(title.toLowerCase());
  }
  if (!destination) return local;
  return articles.size >= 3 && headlines.size >= 3 && !PITCH.test(body.innerText);
}

function baseReport(elements: number, textLen: number): FrameSelf {
  const proto = location.protocol;
  const here = location.hostname;
  const top = topHost();
  return {
    depth: location.ancestorOrigins?.length ?? 1,
    xParent: parentOrigin() !== '' && parentOrigin() !== location.origin,
    xTop: !!top && !sameSite(here, top),
    blank: proto === 'about:' || proto === 'blob:' || proto === 'data:' || !here,
    elements,
    textLen,
    cover: 0,
    links: 0,
    linksThird: 0,
    linksRedirect: 0,
    linksSite: 0,
    infoIcon: false,
    closeCtl: false,
    cta: false,
    media: false,
    inputs: 0,
    password: false,
    mapCtl: false,
    playerCtl: false,
    chart: false,
    pager: false,
    longText: textLen >= 1200,
    empty: false,
    kids: 0,
  };
}

/** Describe this frame's own document (not its child frames: they report for themselves). */
export function describeSelf(): FrameSelf {
  const vw = Math.max(1, innerWidth);
  const vh = Math.max(1, innerHeight);
  const area = vw * vh;
  const all = document.getElementsByTagName('*');
  const elements = all.length;
  const body = document.body;
  const text = (body?.innerText ?? '').replace(/\s+/g, ' ').trim();
  const here = location.hostname;
  const top = topHost();
  const s = baseReport(elements, text.length);
  if (!body) {
    s.empty = true;
    return s;
  }
  // A service link on a loading screen can lead to a third site. Wait
  // for the actual content before interpreting that link as a creative.
  if (body.matches('[aria-busy=true]') || body.querySelector('[aria-busy=true]') ||
      /^(?:loading|please wait|preparing (?:stories|headlines|results))\b/i.test(text) ||
      /\b(?:(?:loading|fetching|preparing) (?:the )?(?:latest )?(?:stories|news|headlines|results|content|articles|feed|updates)\b|(?:loading|fetching|please wait)\s*(?:…|\.{3}))/i.test(text)) s.loadingContent = true;
  if (s.depth === 1 && s.xTop && !s.blank && !s.loadingContent && elements <= 48 &&
      document.readyState === 'complete' && disclosedOffer(body, text)) {
    s.disclosedOffer = s.cta = true;
  } else if (independentContent(body)) s.independentContent = true;
  // A page-sized document (an embedded article, a forum) is not a creative: count only.
  const heavy = elements > 2500;
  let mediaSeen = false;
  if (!heavy) {
    for (const m of body.querySelectorAll(MEDIA)) {
      const r = m.getBoundingClientRect();
      if (!visible(m, r)) continue;
      mediaSeen = true;
      if ((Math.min(r.right, vw) - Math.max(r.left, 0)) * (Math.min(r.bottom, vh) - Math.max(r.top, 0)) >= area * 0.2) s.media = true;
    }
    // A background image on a large block counts as media too (many creatives draw with CSS).
    if (!s.media) {
      for (const el of [body, ...body.querySelectorAll('div, a, section, span')].slice(0, 400)) {
        const r = el.getBoundingClientRect();
        if (r.width * r.height < area * 0.2) continue;
        if (/url\(/.test(getComputedStyle(el).backgroundImage)) {
          s.media = mediaSeen = true;
          break;
        }
      }
    }
  }
  let pagerNums: number[] = [];
  let merchant: Element | undefined;
  let coversFrame = false;
  let disclosureIcon = false;
  for (const a of body.querySelectorAll('a[href], [role=link]')) {
    const href = a.getAttribute('href') ?? '';
    let u: URL | null = null;
    try {
      u = href ? new URL(href, location.href) : null;
    } catch {
      u = null;
    }
    const r = a.getBoundingClientRect();
    const t = (a.textContent ?? '').trim();
    if (/^\d{1,3}$/.test(t)) pagerNums.push(Number(t));
    if (u && (u.protocol === 'http:' || u.protocol === 'https:')) {
      s.links++;
      const dest = redirectTarget(u) ?? u.hostname;
      // Service links can lead to a different domain before an embedded
      // feed is ready. They count as links but cannot establish a sale.
      const service = serviceLink(a, t);
      if (!service && dest && (!here || !sameSite(dest, here)) && (!top || !sameSite(dest, top))) {
        s.linksThird++;
        merchant = a;
      }
      if (dest && top && sameSite(dest, top)) s.linksSite = (s.linksSite ?? 0) + 1;
      if (!service && redirectShaped(u)) s.linksRedirect++;
    }
    if (heavy || !visible(a, r)) continue;
    const covered = (Math.min(r.right, vw) - Math.max(r.left, 0)) * (Math.min(r.bottom, vh) - Math.max(r.top, 0));
    const share = Math.max(0, covered) / area;
    if (a === merchant && share >= 0.7 && r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh) coversFrame = true;
    // The clickable wraps media, or lies over it (a click-through overlay on a canvas/video).
    if (share > s.cover && (a.querySelector(MEDIA) || /url\(/.test(getComputedStyle(a).backgroundImage) || (mediaSeen && share >= 0.5))) s.cover = Math.min(1, share);
    // The "why this ad" icon: a tiny corner link showing a picture or a mark, not a word or number.
    if (r.width <= 44 && r.height <= 44 && inCorner(r, vw, vh) && vw >= 100 && vh >= 40 && (a.querySelector('img, svg, i, span:empty') || t.length <= 1) && !/^\d+$/.test(t)) {
      s.infoIcon = true;
      if (a !== merchant && u && /^https?:$/.test(u.protocol) &&
          [a.getAttribute('title'), a.getAttribute('aria-label')].some(name => /^why this ad\??$/i.test(name?.trim() ?? ''))) {
        disclosureIcon = true;
      }
    }
    if (t.length <= 30 && CTA.test(t)) s.cta = true;
  }
  if (!heavy) {
    for (const b of body.querySelectorAll('button, [role=button], div, span, img, svg')) {
      const r = b.getBoundingClientRect();
      if (r.width > 44 || r.height > 44 || r.width < 6 || r.height < 6 || !inCorner(r, vw, vh)) continue;
      const name = ((b.getAttribute('aria-label') || b.getAttribute('title') || b.getAttribute('alt') || b.textContent || '') as string).trim();
      if (CLOSE.test(name)) s.closeCtl = true;
      else if ((b.tagName === 'IMG' || b.tagName === 'svg' || b.tagName === 'SVG') && b.closest('a[href]') && vw >= 100 && vh >= 40 && visible(b, r)) s.infoIcon = true;
    }
    for (const b of body.querySelectorAll('button, [role=button], input[type=submit], input[type=button]')) {
      const t = ((b as HTMLInputElement).value || b.textContent || '').trim();
      if (t.length <= 30 && CTA.test(t)) s.cta = true;
      const name = `${b.getAttribute('aria-label') ?? ''} ${b.getAttribute('title') ?? ''}`;
      if (ZOOM.test(name)) s.mapCtl = true;
      if (PLAY.test(name.trim()) || PLAY.test(t)) s.playerCtl = s.playerCtl || !!body.querySelector('input[type=range], [role=slider]');
    }
  }
  for (const f of body.querySelectorAll(FRAME_FIELDS)) {
    const r = f.getBoundingClientRect();
    if (visible(f, r)) s.inputs++;
  }
  s.password = !!body.querySelector('input[type=password]');
  if (body.querySelector(PLAYER)) s.playerCtl = true;
  // Map tiles: several square 256/512 px images.
  let tiles = 0;
  for (const img of body.querySelectorAll('img')) if ((img.naturalWidth === 256 && img.naturalHeight === 256) || (img.naturalWidth === 512 && img.naturalHeight === 512)) tiles++;
  if (tiles >= 6) s.mapCtl = true;
  // A chart: an svg with many numeric labels.
  for (const svg of body.querySelectorAll('svg')) {
    let n = 0;
    for (const t of svg.querySelectorAll('text')) if (/^[\d.,%$€£ -]+$/.test((t.textContent ?? '').trim())) n++;
    if (n >= 6) {
      s.chart = true;
      break;
    }
  }
  pagerNums = [...new Set(pagerNums)].sort((a, b) => a - b);
  for (let i = 0; i + 2 < pagerNums.length; i++) if (pagerNums[i + 1] === pagerNums[i] + 1 && pagerNums[i + 2] === pagerNums[i] + 2) s.pager = true;
  if (!s.longText && !heavy) {
    for (const el of body.querySelectorAll('div, section, article, pre')) {
      if (el.scrollHeight > el.clientHeight + 200 && (el.textContent ?? '').length >= 400 && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
        s.longText = true;
        break;
      }
    }
  }
  // The longest run of look-alike items (same tag and class, each at least 80×80 px): a feed
  // or a carousel of stories rather than one creative.
  if (!heavy) {
    let best = 0;
    let checked = 0;
    for (const p of body.querySelectorAll('ul, ol, div, section')) {
      if (p.children.length < 3) continue;
      if (++checked > 300) break;
      const groups = new Map<string, number>();
      for (const c of p.children) {
        const r = c.getBoundingClientRect();
        if (r.width < 80 || r.height < 80) continue;
        const k = `${c.tagName}.${typeof c.className === 'string' ? c.className.split(/\s+/)[0] : ''}`;
        groups.set(k, (groups.get(k) ?? 0) + 1);
      }
      for (const n of groups.values()) best = Math.max(best, n);
    }
    s.items = best;
  }
  // Keep both links in the model inputs. The disclosure is not a second
  // destination for the early timing check. A scripted frame still waits.
  if (disclosureIcon && coversFrame && s.links === 2 && s.linksThird === 1 && !s.linksSite &&
      s.xTop && top && here && !s.inputs && !s.loadingContent && document.readyState === 'complete' &&
      !document.scripts.length && !body.querySelector('iframe, form, button, object, embed, [aria-busy], [onclick]')) {
    s.disclosedClick = true;
  }
  // A self-contained text creative may have no link. Don't infer this
  // from a blank document, a loading image, a widget or a scripted feed.
  if (text.length >= 4 && text.length <= 90 && !mediaSeen && !s.links && !s.inputs &&
      document.readyState === 'complete' && !document.scripts.length &&
      !body.querySelector('a,button,form,iframe,object,embed,[role],img,svg,canvas,video,audio,[onclick]') &&
      !/\b(?:loading|waiting|please wait)\b|…|\.\.\./i.test(text)) {
    if (/^(?:buy|shop|order|book)\s+\S|\b(?:sale|\d{1,2}\s*%\s*off)\b|\b(?:from|only)\s*[£€$]\s*\d/i.test(text)) s.staticOffer = true;
    if (vh <= 100 && vw >= 3 * vh) s.staticBanner = true;
  }
  // A single text panel can be its own click target. Require an explicit
  // discount and redemption instruction, with no navigation, feed, form
  // or loading script. Send only the existing boolean, never a coupon code.
  if (s.xTop && !s.links && !s.inputs && !mediaSeen && text.length <= 220 &&
      document.readyState === 'complete' && !document.scripts.length &&
      /\b[1-9]\d?\s*%\s*off\b/i.test(text) && /\b(?:use|enter|apply) (?:promo )?code[: ]+[-A-Z0-9]{4,20}\b/i.test(text) &&
      !body.querySelector('a, button, form, iframe, object, embed, img, svg, canvas, video, audio, article, nav, [aria-busy]')) {
    const actions = body.querySelectorAll('[role], [onclick], [tabindex]');
    if (!actions.length || (actions.length === 1 && actions[0]!.matches('[role=link][tabindex="0"][onclick]') &&
        (actions[0] as HTMLElement).innerText.replace(/\s+/g, ' ').trim() === text)) s.staticOffer = true;
  }
  s.empty = s.textLen < 2 && !mediaSeen && !body.querySelector('iframe, embed, object');
  return s;
}

type Send = (msg: ContentToSw) => Promise<unknown>;

/** The <iframe>/<frame> element of this document whose window sent a message. */
function frameOf(src: MessageEventSource | null): HTMLIFrameElement | HTMLFrameElement | null {
  if (!src) return null;
  for (const f of document.querySelectorAll('iframe, frame')) {
    try {
      if ((f as HTMLIFrameElement).contentWindow === src) return f as HTMLIFrameElement;
    } catch {
      /* detached */
    }
  }
  return null;
}

/**
 * Child-frame token bookkeeping in every frame, and the self-report in child frames.
 * `onKid` is called (in any frame) when a child frame announces or refreshes its token.
 */
export class FrameRelay {
  readonly token = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  /** Child frame element → its latest token. */
  readonly kids = new Map<Element, string>();
  private timers: ReturnType<typeof setTimeout>[] = [];
  private again: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private startedAt = 0;
  private canReport = false;
  private lastVisible?: FrameSelf;
  private replacementWatch?: MutationObserver;
  // A small direct creative can rotate to a live service and back. This
  // records eligibility for a fresh measurement, never a hide decision.
  private rotating = false;
  private releaseRelay?: () => void;
  /** Set by a frame that runs Winnow fully (a large child frame): it keeps learning its own
   *  child frames' tokens after its reports stop, for its own regions. */
  persistent = false;

  private send: Send;
  private onKid?: (frame: Element, token: string) => void;

  constructor(send: Send, onKid?: (frame: Element, token: string) => void) {
    this.send = send;
    this.onKid = onKid;
  }

  start(): void {
    const onMessage = (e: MessageEvent) => {
      const d = e.data as Record<string, unknown> | null;
      if (!d || typeof d !== 'object' || typeof d[MSG] !== 'string') return;
      const token = d[MSG] as string;
      if (!/^[a-z0-9]{8,40}$/.test(token)) return;
      const f = frameOf(e.source);
      if (!f) return;
      this.kids.set(f, token);
      this.onKid?.(f, token);
      // A child that filled in late changes what this frame reports.
      if (window === window.top || !this.canReport) return;
      clearTimeout(this.again);
      this.again = setTimeout(() => {
        // The child's new token can refer to an entirely new document.
        // Do not reclassify a collapsed frame with zero-sized geometry.
        if (this.lastVisible && (this.stopped || !document.body?.getClientRects().length)) void this.checkNestedReplacement();
        else if (!this.stopped) void this.report();
        else this.releaseRelay?.();
      }, 300);
    };
    addEventListener('message', onMessage);
    if (window === window.top) return;
    // A child frame reads nothing and reports nothing where Winnow doesn't run (a page on the
    // "Never run on" list; "Pause on this site" adds one). Settings are readable only by the
    // service worker (storage access is limited to trusted contexts, for the API key), so the
    // frame asks once, with a message that carries nothing about the page.
    const go = () => {
      this.canReport = true;
      this.startedAt = performance.now();
      for (const at of REPORT_AT) this.timers.push(setTimeout(() => void this.report(), at));
      this.watchQuiet();
      // End scheduled reporting. Collapsed containers only relay keep signals.
      this.timers.push(setTimeout(() => this.stop(onMessage), REPORT_AT[REPORT_AT.length - 1] + 2000));
    };
    void this.allowedHere().then((ok) => {
      if (ok === true || ok === 'wait') listenForPlayer(this.send);
      if (ok === true) return go();
      if (ok !== 'wait') return this.stop(onMessage);
      // Manual mode, page not scanned yet: read nothing, say nothing, until the page's scan
      // starts (round 7, M6). One listener, no timers.
      const listener = (m: unknown) => {
        if ((m as { type?: string } | null)?.type !== 'frameGo') return;
        chrome.runtime.onMessage.removeListener(listener);
        go();
      };
      try {
        chrome.runtime.onMessage.addListener(listener);
      } catch {
        this.stop(onMessage);
      }
    });
  }

  private quiet = false;
  /** Most creatives are complete soon after their frame has loaded: say so then, not at 1.2 s. */
  private watchQuiet(): void {
    let last = '';
    const look = () => {
      const age = performance.now() - this.startedAt;
      if (this.stopped || age >= FRAME_SETTLED_MS - QUIET_LOOK_MS) return;
      const now = document.readyState === 'complete' ? `${document.getElementsByTagName('*').length}/${document.body?.textContent?.length ?? 0}/${performance.getEntriesByType('resource').length}/${this.kids.size}` : '';
      // A single linked image can be a poster for a feed that has
      // yet to initialise. Two identical counts only one tick apart
      // aren't enough evidence of stability for that sparse document.
      const poster = now && now === last && !this.kids.size && document.images.length === 1 &&
        document.links.length === 1 && !this.lastVisible?.textLen;
      if (now && now === last && (!poster || age >= 3 * QUIET_LOOK_MS)) {
        this.quiet = true;
        void this.report();
        return;
      }
      last = now;
      this.timers.push(setTimeout(look, QUIET_LOOK_MS));
    };
    look();
  }

  private async allowedHere(): Promise<boolean | 'wait'> {
    try {
      const r = (await this.send({ type: 'frameCheck' })) as { ok?: boolean; wait?: boolean } | undefined;
      return r?.ok === true ? true : r?.wait ? 'wait' : false;
    } catch {
      return false;
    }
  }

  private stop(onMessage: (e: MessageEvent) => void): void {
    this.stopped = true;
    // A held container still has layout. Like a collapsed one it must
    // pass a veto from a nested offer, even after the last timed report.
    // Leave no listener on a leaf or an excluded page.
    const relayOnly = this.canReport && this.lastVisible && !replacement(this.lastVisible) &&
      [...this.kids.keys()].some(el => el.isConnected);
    if (!this.persistent) {
      if (relayOnly) this.releaseRelay = () => {
        removeEventListener('message', onMessage);
        this.releaseRelay = undefined;
      };
      else removeEventListener('message', onMessage);
    }
    for (const t of this.timers) clearTimeout(t);
    if (!relayOnly) clearTimeout(this.again);
    this.timers = [];
  }

  private async checkNestedReplacement(): Promise<void> {
    if (replacement(this.lastVisible) || await this.allowedHere() !== true) {
      this.releaseRelay?.();
      return;
    }
    const children = [...this.kids].filter(([el]) => el.isConnected).slice(0, 24);
    if (!children.length) return;
    // A postMessage is only a notification. Trust only the extension's
    // stored reports and recheck the frame/token association after the await.
    const tokens = children.map(([, token]) => token);
    const reports = await this.send({ type: 'frameSelfGet', tokens }).catch(() => undefined) as Record<string, FrameSelf> | undefined;
    if (!reports || (!this.stopped && document.body?.getClientRects().length)) return;
    for (const [el, token] of children) {
      const reason = replacement(reports[token]);
      if (reason && el.isConnected && this.kids.get(el) === token) return this.keepReplacement(reason);
    }
  }

  private async keepReplacement(reason: Replacement): Promise<void> {
    if (replacement(this.lastVisible)) return;
    // A new document loaded inside an already hidden slot has no previous
    // measurements. Send only a conservative keep signal in that case.
    const prior = this.lastVisible ?? baseReport(document.getElementsByTagName('*').length, 0);
    const keep = { ...prior, empty: false };
    if (reason === 'publisher') {
      keep.linksSite = 1;
      keep.links = Math.max(1, prior.links);
    } else if (reason === 'form') keep.inputs = 1;
    else if (reason === 'player') keep.playerCtl = true;
    else keep.independentContent = true;
    if (!canRotate(reason)) this.rotating = false;
    if (!this.rotating) this.stopWatchingReplacement();
    this.releaseRelay?.();
    this.lastVisible = keep;
    await this.publish(keep, []);
  }

  private stopWatchingReplacement(): void {
    this.replacementWatch?.disconnect();
    this.replacementWatch = undefined;
  }

  /** A page can reuse an embedded document without changing the iframe URL.
   * Only recheck an offer on a link or control change, never by polling. Held
   * spaces can still have layout. Without layout we only veto a hide. */
  private watchReplacement(): void {
    if (this.replacementWatch) return;
    let queued = false;
    let lastCheck = -Infinity;
    const observer = new MutationObserver(changes => {
      if (queued) return;
      if (!this.lastVisible?.disclosedOffer && !changes.some(r => (r.target instanceof Element && r.target.closest(WATCH_TARGETS)) ||
          [...r.addedNodes, ...r.removedNodes].some(n => n instanceof Element && (n.matches(WATCH_TARGETS) || n.querySelector(WATCH_TARGETS))))) return;
      queued = true;
      // Check the first possible replacement promptly. Keep the rate
      // limit on further checks and the full delay for a returning offer.
      const delay = replacement(this.lastVisible) ? 200 : Math.max(0, 200 - (performance.now() - lastCheck));
      setTimeout(async () => {
        if (this.replacementWatch !== observer) return;
        lastCheck = performance.now();
        const allowed = await this.allowedHere();
        if (this.replacementWatch !== observer) return;
        queued = false;
        if (allowed !== true) {
          this.stopWatchingReplacement();
          return;
        }
        // Even a text-only change can turn a button offer into a service.
        // A collapsed frame cannot prove that its disclosure still applies.
        if (this.lastVisible?.disclosedOffer) return this.keepReplacement('independent');
        if (this.rotating && canRotate(replacement(this.lastVisible))) {
          // No cached decision. A new single creative must be fully laid
          // out, with the entire visible message inside the merchant link.
          // Avoid measuring an article or a form on every control change.
          const body = document.body;
          if (!body || document.links.length !== 1 || body.getElementsByTagName('*').length > 32 ||
              body.querySelector(`${ACTION},input,select,textarea,iframe,video,audio,[contenteditable],[tabindex]:not(a)`)) return;
          const link = body.querySelector('a[href]');
          if (!link?.querySelector('img') || !CTA.test(link.textContent?.trim() ?? '') ||
              body.innerText.trim() !== link.textContent?.trim()) return;
          await this.report(true);
        } else await this.checkReplacement();
      }, delay);
    });
    observer.observe(document, this.lastVisible?.disclosedOffer
      ? { subtree: true, childList: true, attributes: true, characterData: true }
      : { subtree: true, childList: true, attributeFilter: ['href', 'type', 'disabled', 'readonly', 'contenteditable', 'controls', 'role', 'aria-label'] });
    this.replacementWatch = observer;
  }

  private async checkReplacement(): Promise<void> {
    if (replacement(this.lastVisible) || !document.body) return;
    if (this.lastVisible?.disclosedOffer) return; // any change is watched above
    if (document.body.querySelector(FRAME_FIELDS)) return this.keepReplacement('form');
    if (document.body.querySelector(PLAYER)) return this.keepReplacement('player');
    const top = topHost();
    if (top) for (const link of document.links ?? []) {
      let url: URL;
      try { url = new URL(link.href); } catch { continue; }
      if (/^https?:$/.test(url.protocol) && sameSite(redirectTarget(url) ?? url.hostname, top))
        return this.keepReplacement('publisher');
    }
    if (independentContent(document.body)) return this.keepReplacement('independent');
  }

  private async report(rotation = false): Promise<void> {
    if (!document.body) return;
    // A collapsed frame has no measurable geometry. Never use a zero-sized
    // snapshot to classify it. New controls or a link back to the publisher
    // can veto the old decision without reading any field value.
    if (innerWidth < 2 || innerHeight < 2 || document.body.getClientRects().length === 0) {
      if (this.lastVisible && offerReported(this.lastVisible)) this.watchReplacement();
      return this.checkReplacement();
    }
    let self: FrameSelf;
    try {
      self = describeSelf();
    } catch {
      return;
    }
    const age = performance.now() - this.startedAt;
    if (age < FRAME_SETTLED_MS || (document.readyState !== 'complete' && age < REPORT_AT[REPORT_AT.length - 1])) {
      self.early = true;
      if (this.quiet && document.readyState === 'complete') self.quiet = true;
    }
    const vw = Math.max(1, innerWidth);
    const vh = Math.max(1, innerHeight);
    const kids: { token: string; share: number }[] = [];
    for (const [el, token] of this.kids) {
      if (!el.isConnected) continue;
      const r = el.getBoundingClientRect();
      const w = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
      const h = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
      kids.push({ token, share: (w * h) / (vw * vh) });
    }
    const singleOffer = !kids.length && self.links === 1 && self.linksThird === 1 &&
      self.cover >= 0.7 && offerReported(self);
    if (rotation && !singleOffer) return;
    this.rotating = singleOffer || (this.rotating && canRotate(replacement(self)) && !kids.length);
    if (!!this.lastVisible?.disclosedOffer !== !!self.disclosedOffer) this.stopWatchingReplacement();
    this.lastVisible = self;
    if (this.rotating || offerReported(self)) this.watchReplacement();
    else this.stopWatchingReplacement();
    await this.publish(self, kids.map((k) => `${k.token}:${k.share.toFixed(3)}`));
  }

  private async publish(self: FrameSelf, kids: string[]): Promise<void> {
    try {
      await this.send({ type: 'frameSelf', token: this.token, self, kids });
    } catch {
      return;
    }
    // Only once the report is stored does the parent learn the token, so its request finds it.
    try {
      window.parent.postMessage({ [MSG]: this.token }, '*');
    } catch {
      /* no parent */
    }
  }
}
