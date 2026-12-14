import { isStop } from './dom.ts';
import { controlName } from './playerTask.ts';
import { addsControl, adjacentCaption, bannerPicture } from './furniture.ts';
import type { PlayerWatchMessage } from '../shared/types.ts';

const TOGGLE = '[aria-expanded],[aria-pressed],[aria-checked],[aria-haspopup],[aria-controls],[aria-labelledby],[role],[popovertarget],[commandfor],[form],[contenteditable]';

/** A frame can navigate itself across origins without a change to its src.
 * Distinguish an inserted frame's initial load from later navigations.
 * Never access the child document or retain its URL. */
const loadedFrames = new WeakSet<Element>();
const watchedFrames = new WeakMap<Element, { start(): void; release(): void }>();
let watchedPlayers = 0;
export function frameLoaded(event: Event): void {
  const frame = event.target;
  if (!event.isTrusted || !(frame instanceof HTMLIFrameElement)) return;
  const watch = watchedFrames.get(frame);
  if (loadedFrames.has(frame)) watch?.release();
  else watch?.start();
  loadedFrames.add(frame);
}

// Prefer an explicit target. A control pointing to another panel must not
// turn a simultaneous change in this recording into a user request.
function requestsPanel(control: Element, media: HTMLIFrameElement): boolean | 'player' {
  const ids = control.getAttribute('aria-controls') || control.getAttribute('popovertarget') || control.getAttribute('commandfor');
  const target = control instanceof HTMLAnchorElement && control.target;
  if (ids) {
    if (control.getRootNode() !== media.getRootNode() || !ids.trim().split(/\s+/).some(id => id &&
        (id === media.id || id === media.parentElement?.id))) return false;
  } else if (target && target !== media.name) return false;
  // A native select can change with no click. Never read its selected
  // value, and ignore clicks that only open its list.
  if (control instanceof HTMLSelectElement) return true;
  if (!ids && !target && control.matches('summary,[aria-expanded],[aria-pressed],[aria-haspopup],[aria-checked]')) return false;
  const label = controlName(control, true).trim().replace(/\s+/g, ' ');
  // Opening a player that's already loaded need not change its DOM at
  // all. Without a target, don't choose between multiple hidden players.
  if ((ids || target || watchedPlayers === 1) &&
      /^(?:open|reopen|show|view|launch|expand) (?:the )?(?:(?:audio|video|media|music|radio|podcast) )?player$/i.test(label)) return 'player';
  if (ids || target) return true;
  // Show and View often disclose material on the page itself. Require
  // a task or player at the end so "lesson transcript" stays local.
  if (/^(?:show|view)\b/i.test(label)) {
    return /\b(?:activit(?:y|ies)|exercises?|challenge|quiz|test|practice|lesson|questions?|game|editor|form|player|recording|video)(?: \d+)?(?:[!…]|\.\.\.)?$/i.test(label);
  }
  return /^(?:open|start|begin|launch|ask|answer|join|try|enter|take|continue|resume|practi[cs]e|test|quiz|solve|edit|write|load|go to)\b/i.test(label);
}

/** Manual mode doesn't scan child documents. Arm only the explicitly picked
 * frame, checking the WindowProxy in both documents before observing it.
 * The index is for routing only. Each hide has its own short-lived token. */
export function watchPlayerFrame(media: HTMLIFrameElement, release: (reason?: 'requested') => void, send: (m: PlayerWatchMessage) => Promise<unknown>) {
  const id = crypto.getRandomValues(new Uint32Array(4)).join('-');
  let index = -1, armed = false, stopped = false;
  // Keep only a local deadline. No event, selector or input is forwarded
  // to the frame. Native keyboard activations also produce trusted clicks.
  let requestedUntil = 0;
  const activation = (event: Event) => {
    if (!event.isTrusted || stopped) return;
    const path = event.composedPath();
    if (path.some(el => el instanceof Element && (el.localName.startsWith('winnow-') ||
        el.hasAttribute('data-winnow-toast') || el === media.parentElement))) return;
    const control = path.find(el => el instanceof Element && el.matches(event.type === 'change'
      ? 'select'
      : 'button,a[href],summary,input[type=button],input[type=submit],[role~=button i],[role~=link i],[role~=tab i],[role~=menuitem i]'));
    if (!(control instanceof Element)) return;
    const request = requestsPanel(control, media);
    if (request === 'player') return release('requested');
    if (request) requestedUntil = performance.now() + 8000;
  };
  window.addEventListener('click', activation, true);
  window.addEventListener('change', activation, true);
  let retry: ReturnType<typeof setTimeout> | undefined;
  const start = () => {
    if (stopped || armed || !media.isConnected) return;
    clearTimeout(retry);
    const target = media.contentWindow;
    index = -1;
    for (let i = 0; i < window.frames.length; i++) if (window.frames[i] === target) {
      index = i;
      break;
    }
    if (index < 0) return release();
    // frames.js runs at document_idle, possibly after this initial pick.
    const request = (attempt: number) => {
      if (stopped || armed) return;
      if (attempt === 4) return release();
      void send({ type: 'playerWatch', id, index });
      retry = setTimeout(() => request(attempt + 1), 120 * 3 ** attempt);
    };
    request(0);
  };
  watchedFrames.set(media, { start, release });
  watchedPlayers++;
  if (loadedFrames.has(media) || document.readyState === 'complete') start();
  return {
    signal(token: string, changed: boolean | 'candidate'): boolean {
      if (token !== id || stopped) return false;
      const passive = changed === 'candidate' && armed && performance.now() >= requestedUntil;
      if ((changed !== false && !passive) || !media.isConnected || window.frames[index] !== media.contentWindow) {
        release();
        return false;
      }
      clearTimeout(retry);
      armed = true;
      return true;
    },
    disconnect(): void {
      if (stopped) return;
      stopped = true;
      window.removeEventListener('click', activation, true);
      window.removeEventListener('change', activation, true);
      clearTimeout(retry);
      watchedFrames.delete(media);
      watchedPlayers--;
      if (index >= 0) void send({ type: 'playerWatch', id, index: null });
    },
  };
}

/** The same corner and close button can host unrelated content on the next visit.
 * Record only a local fingerprint of the media kind, stable route and accessible
 * name. Never use query values, fragments, credentials or opaque identifiers. */
export function playerKey(el: Element): string | null {
  const media = el.querySelector(':scope > :is(iframe,video)');
  if (!media || media.hasAttribute('srcdoc')) return null;
  let route = '';
  if (media instanceof HTMLIFrameElement) {
    if (!media.getAttribute('src')) return null;
    let url: URL;
    try { url = new URL(media.src); } catch { return null; }
    if (!/^https?:$/.test(url.protocol) || url.pathname.length > 180 ||
        !url.pathname.split('/').every(part => /^[a-zA-Z_-]{0,32}$/.test(part))) return null;
    route = url.origin + url.pathname;
  }
  const key = JSON.stringify([media.localName, route, media.getAttribute('title'), media.getAttribute('aria-label')]);
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return '|player-' + (h >>> 0).toString(36);
}

/** A floating player's own close bar and background. Keep this narrow:
 * a second action, even one currently hidden, belongs to the site. */
export function isPlayerShell(el: Element): boolean {
  if (!el.matches('div,aside,section,figure') || el.childElementCount !== 2 || el.shadowRoot || isStop(el) ||
      el.matches(TOGGLE + ',[tabindex],[onclick]') || el.closest('form,a,button,[contenteditable]')) return false;
  const media = el.querySelector(':scope > :is(iframe,video)');
  const button = el.querySelector(':scope > button');
  if (!media || !button || button.childElementCount || button.matches(TOGGLE + ',[title]')) return false;
  const visible = button.textContent.trim();
  const name = (button.getAttribute('aria-label') ?? visible).trim();
  const close = /^(?:close|dismiss)(?: (?:video|player|video player))?$|^×$/i;
  if (!close.test(name) || (visible && !close.test(visible))) return false;
  for (const n of el.childNodes) {
    if (n instanceof Text && n.data.trim()) return false;
  }
  if (getComputedStyle(el).position !== 'fixed') return false;
  const r = el.getBoundingClientRect(), m = media.getBoundingClientRect(), b = button.getBoundingClientRect();
  // A compact corner box, substantially filled by the player.
  return r.width <= 540 && r.height <= Math.min(360, innerHeight / 2) &&
    Math.min(Math.abs(r.left), Math.abs(innerWidth - r.right)) <= 48 &&
    Math.min(Math.abs(r.top), Math.abs(innerHeight - r.bottom)) <= 48 &&
    b.width > 0 && b.height > 0 && b.left >= r.left - 1 && b.right <= r.right + 1 &&
    b.top >= r.top - 1 && b.bottom <= r.bottom + 1 &&
    m.width >= 120 && m.height >= 72 && m.width >= r.width * .8 && m.height >= r.height * .65 &&
    m.left >= r.left - 1 && m.top >= r.top - 1 && m.right <= r.right + 1 && m.bottom <= r.bottom + 1;
}

/** When a fixed strip consists of a labelled picture and its own Close
 * button, outline it as one pick. Smaller can still select the picture. */
function pictureStrip(el: Element): Element | null {
  const a = el.closest('a[href]');
  const strip = a?.parentElement;
  if (!a || !strip || strip.shadowRoot || isStop(strip) || !el.matches('a, img, picture')) return null;
  const label = adjacentCaption(a);
  if (!label || !bannerPicture(a) || getComputedStyle(strip).position !== 'fixed') return null;
  const r = strip.getBoundingClientRect();
  if (r.height > Math.min(180, innerHeight / 3) || (r.top > 20 && r.bottom < innerHeight - 20)) return null;
  let dismiss = false;
  for (const n of strip.childNodes) {
    if (n === a || n === label || (n instanceof Text && !n.data.trim()) || n instanceof Comment) continue;
    if (!(n instanceof Element) || n.shadowRoot || n.matches(TOGGLE + ',[title]')) return null;
    if (n.matches('br,wbr')) continue;
    if (dismiss || !n.matches('button') || n.childElementCount || n.closest('form') ||
        !/^(?:close(?: ad)?|dismiss|×)$/i.test((n.getAttribute('aria-label') || n.textContent || '').trim())) return null;
    dismiss = true;
  }
  return strip;
}

/** Same boundary on the first pick, on a saved visit and after updates. */
export function isPictureStrip(el: Element): boolean {
  const link = el.querySelector(':scope > a[href]');
  return !!link && pictureStrip(link) === el;
}

/**
 * The picked block together with its caption, when the two are all their parent holds (a rail's
 * "From our partners" heading above its list): hiding only the list would leave the heading
 * behind as an orphan (reviewer 3's m1).
 */
export function withCaption(el: Element): Element {
  if (el.matches('iframe,video') && el.parentElement && isPlayerShell(el.parentElement)) return el.parentElement;
  const strip = pictureStrip(el);
  if (strip) return strip;
  const p = el.parentElement;
  if (!p || p === document.body || p === document.documentElement) return el;
  const kids = [...p.children].filter((k) => k !== el && !['SCRIPT', 'STYLE', 'TEMPLATE'].includes(k.tagName) && (k as HTMLElement).offsetHeight > 0);
  if (kids.length !== 1) return el;
  // Querying only inside the sibling missed a button or link that
  // was itself the sibling, including controls revealed by a breakpoint.
  if (p.shadowRoot || [...p.children].some(k => k !== el && (k.matches('a[href], [onclick]') || addsControl(k)))) return el;
  const c = kids[0]!;
  const text = (c.textContent ?? '').trim();
  const captionLike = text.length > 0 && text.length <= 80 && !c.querySelector('a[href], img, iframe, video, input, button') && c.getBoundingClientRect().height <= 64;
  if (!captionLike) return el;
  const pb = p.getBoundingClientRect();
  if (pb.height > el.getBoundingClientRect().height + 120 || isStop(p)) return el;
  return p;
}
