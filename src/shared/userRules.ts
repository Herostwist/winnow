/**
 * The user's own decisions, remembered per site: "Not an ad" on a hidden or highlighted region,
 * and "Hide this" on something Winnow missed. These are the ONLY things Winnow remembers across
 * visits; model verdicts are never persisted.
 *
 * A rule is keyed by the site (registrable domain) and a content-aware signature:
 *  - `sig`    the region's content signature (text, label, link and frame hosts, image alts),
 *             so the same box with the same content matches; left empty when the region has
 *             little text (empty ad frames from one host would all share one signature);
 *  - `shape`  a structural key (tag, readable class/id names, frame host, size in 40 px steps)
 *  - `path`   a short structural path to the element (siblings told apart by position).
 *             Shape AND path together identify the same slot, so a box whose content changes
 *             on every visit still matches, but a look-alike box elsewhere on the page does not.
 *             "Hide this" also uses the path to find the element again. Paths are built from the
 *             user's own pick or correction, never from a list, and are never shown to a model.
 * Rules expire after RULE_TTL_DAYS; Settings → "Your corrections" lists them for review and removal.
 * A "Not an ad" rule always wins: the model is not asked about a region it matches.
 */
export type UserAction = 'keep' | 'hide';

export interface UserRule {
  id: string;
  /** Registrable domain, e.g. "example.co.uk". */
  site: string;
  action: UserAction;
  sig: string;
  shape: string;
  path?: string;
  /** "Hide this": true for a pop-up taken away as a whole, false for one part of a pop-up (round 10). */
  popup?: boolean;
  /** A fixed picture with its label. Recheck before including the surrounding strip. */
  strip?: true;
  /** A compact floating video and its own dismissal control. */
  player?: true;
  /** Short excerpt shown in Settings so the user can recognise the rule. */
  text: string;
  created: number;
  expires: number;
}

/** What the content script needs for one site (sent in the hello response). */
export interface SiteRules {
  keep: { sig: string; shape: string; path?: string }[];
  hide: { id: string; sig: string; shape: string; path: string; strip?: true; player?: true; popup?: boolean }[];
}

export const RULE_TTL_DAYS = 180;
/** How much of a region's text a correction keeps, so you can recognise it (docs/PRIVACY.md says the same). */
export const RULE_TEXT_CHARS = 80;
export const MAX_RULES = 1000;
const KEY = 'userRules';

export function newRule(site: string, action: UserAction, r: { sig: string; shape: string; path?: string; strip?: true; player?: true; popup?: boolean; text: string }, now = Date.now()): UserRule {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (x) => x.toString(16).padStart(2, '0')).join('');
  return { id, site, action, sig: String(r.sig).slice(0, 200), shape: String(r.shape).slice(0, 200), path: r.path ? String(r.path).slice(0, 300) : undefined, ...(r.strip === true ? { strip: true as const } : {}), ...(r.player === true ? { player: true as const } : {}), ...(typeof r.popup === 'boolean' ? { popup: r.popup } : {}), text: String(r.text).slice(0, RULE_TEXT_CHARS), created: now, expires: now + RULE_TTL_DAYS * 86400_000 };
}

/** Drop expired rules; a newer rule for the same site + sig/shape replaces an older one. */
export function upsert(rules: UserRule[], rule: UserRule, now = Date.now()): UserRule[] {
  const same = (r: UserRule) => (!!r.sig && r.sig === rule.sig) || (!!r.path && r.path === rule.path && (rule.action === 'keep' ? sameKeepShape(r.shape, rule.shape) : r.shape === rule.shape));
  const live = rules.filter((r) => r.expires > now && !(r.site === rule.site && same(r) && (rule.action === 'keep' || r.action === rule.action)));
  live.push(rule);
  return live.slice(-MAX_RULES);
}

export function forSite(rules: UserRule[], site: string, now = Date.now()): SiteRules {
  const out: SiteRules = { keep: [], hide: [] };
  for (const r of rules) {
    if (r.site !== site || r.expires <= now) continue;
    if (r.action === 'keep') out.keep.push({ sig: r.sig, shape: r.shape, path: r.path });
    else if (r.path) out.hide.push({ id: r.id, sig: r.sig, shape: r.shape, path: r.path, ...(r.strip === true ? { strip: true as const } : {}), ...(r.player === true ? { player: true as const } : {}), ...(typeof r.popup === 'boolean' ? { popup: r.popup } : {}) });
  }
  return out;
}

/** Only keeps may ignore a size change. Collapsing a neighbouring tile
 * changes the track width in an auto-fit grid, sometimes within one scan.
 * Preserve all structural tokens, including the embedded frame host. */
function sameKeepShape(a: string, b: string): boolean {
  if (a === b) return true;
  const size = /\|\d+x\d+$/;
  return size.test(a) && size.test(b) && a.slice(0, a.lastIndexOf('|')) === b.slice(0, b.lastIndexOf('|'));
}

/** Compute the structural path only once, and only for a possible match. */
export function matchesKeep(site: SiteRules | undefined, sig: string, shape: string, path?: string | (() => string)): boolean {
  let resolved = typeof path === 'string' ? path : undefined;
  return !!site?.keep.some(k => {
    if (k.sig && k.sig === sig) return true;
    if (!k.path || !sameKeepShape(k.shape, shape)) return false;
    if (typeof path === 'function') resolved ??= path();
    return k.path === resolved;
  });
}

export async function loadRules(): Promise<UserRule[]> {
  const got = await chrome.storage.local.get(KEY);
  const now = Date.now();
  const all = Array.isArray(got[KEY]) ? (got[KEY] as UserRule[]) : [];
  return all.filter((r) => r && typeof r.site === 'string' && r.expires > now);
}

export async function saveRules(rules: UserRule[]): Promise<void> {
  await chrome.storage.local.set({ [KEY]: rules });
}

export const USER_RULES_KEY = KEY;
