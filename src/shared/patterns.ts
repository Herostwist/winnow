/**
 * Site rule patterns ("Always run on" / "Never run on").
 *
 * Patterns are matched against the hostname of the top-level page only (child
 * frames follow their tab). Semantics:
 *
 *   example.com        example.com AND every subdomain (www.example.com, a.b.example.com)
 *   *.example.com      subdomains only (www.example.com) — NOT the apex example.com
 *   news.*             any host whose first label is "news" (news.example.com, news.example.co.uk)
 *   shop.*.com         "shop", then one or more labels, then "com"
 *   *                  every site
 *
 * A `*` always stands for one or more whole labels; it cannot be part of a label
 * ("ex*mple.com" is invalid). Matching is case-insensitive. Users may paste a full
 * URL; `normalizePattern` reduces it to its hostname. Ports and paths are ignored.
 * Internationalised names are stored in punycode (what the matcher compares against) and
 * shown to the user in Unicode (`displayPattern`).
 *
 * User-facing words: a host is made of "name parts" (never "labels"), and an entry that is not
 * a website at all (chrome://…, about:…, mailto:…, "not a url") is "not a web address".
 */

import { PSL_RULES } from './psl-data.ts';

export interface PatternCheck {
  ok: boolean;
  /** Normalised form to store, when ok. */
  value?: string;
  error?: string;
  /** Parts of what was typed that a site pattern cannot hold and were dropped (m2). */
  dropped?: ('path' | 'port')[];
}

/** What a valid entry looks like, for an entry with no site in it ("", "http://"). */
export const NO_SITE = 'Enter a site, like example.com or *.example.com';

/** Said of anything that is not a website (reviewer, interim 7, M11 and L10). */
export const NOT_WEB = 'is not a web address. Enter a site, like example.com.';

const LABEL = /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/;

/**
 * The scheme of an entry that names one other than http(s) ("chrome", "about", "mailto"), or ''.
 * "localhost:8080" and "example.com:443/x" are a host and a port, not a scheme.
 */
export function foreignScheme(raw: string): string {
  const m = /^([a-z][a-z0-9+.-]*):(?!\d+(?:$|[/?#]))/i.exec(raw.trim());
  if (!m) return '';
  const scheme = m[1]!.toLowerCase();
  return scheme === 'http' || scheme === 'https' ? '' : scheme;
}

function toAsciiHost(host: string): string | null {
  try {
    // URL performs IDNA (punycode) conversion and lowercasing for us.
    return new URL(`http://${host}/`).hostname;
  } catch {
    return null;
  }
}

/** Validate and normalise one user-entered pattern. */
export function normalizePattern(raw: string): PatternCheck {
  let s = raw.trim().toLowerCase();
  if (!s) return { ok: false, error: NO_SITE };
  const scheme = foreignScheme(s);
  if (scheme) return { ok: false, error: notWeb(raw.trim(), scheme) };
  // Accept pasted URLs: strip scheme, path, query, port, credentials. Patterns are per site,
  // so a path or a port is dropped, and the caller says so.
  const dropped: ('path' | 'port')[] = [];
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  const pathMatch = /[/?#](.*)$/.exec(s);
  if (pathMatch && pathMatch[0].replace(/^\/$/, '') !== '') dropped.push('path');
  s = s.replace(/[/?#].*$/, '');
  s = s.replace(/^.*@/, '');
  if (/:\d+$/.test(s)) dropped.push('port');
  s = s.replace(/:\d+$/, '');
  s = s.replace(/\.$/, '');
  if (!s) return { ok: false, error: NO_SITE };
  if (s === '*') return { ok: true, value: '*' };
  if (/\s/.test(s)) return { ok: false, error: `“${raw.trim()}” ${NOT_WEB}` };
  // IPv6 literal
  if (s.startsWith('[') && s.endsWith(']')) return { ok: true, value: s };
  const labels = s.split('.');
  if (labels.some((l) => l === '')) return { ok: false, error: 'Empty name part (two dots in a row?)' };
  const out: string[] = [];
  for (const label of labels) {
    if (label === '*') {
      out.push('*');
      continue;
    }
    if (label.includes('*')) return { ok: false, error: '“*” must stand for a whole name part, e.g. *.example.com' };
    const ascii = /^[\x00-\x7f]*$/.test(label) ? label : toAsciiHost(label);
    if (!ascii || !LABEL.test(ascii)) return { ok: false, error: `“${label}” is not a valid host name part` };
    out.push(ascii);
  }
  if (out.every((l) => l === '*')) return { ok: true, value: '*', ...(dropped.length ? { dropped } : {}) };
  return { ok: true, value: out.join('.'), ...(dropped.length ? { dropped } : {}) };
}

const cache = new Map<string, RegExp>();

function compile(pattern: string): RegExp {
  let re = cache.get(pattern);
  if (re) return re;
  const labels = pattern.split('.');
  const parts = labels.map((l) => (l === '*' ? '[^.]+(?:\\.[^.]+)*' : l.replace(/[-_]/g, (c) => `\\${c}`)));
  const body = parts.join('\\.');
  // A pattern without any wildcard also matches its subdomains.
  const src = pattern.includes('*') ? `^${body}$` : `^(?:[^.]+\\.)*${body}$`;
  re = new RegExp(src);
  cache.set(pattern, re);
  return re;
}

/** A sentence for the user about what a pattern dropped, or ''. */
export function droppedNote(r: PatternCheck): string {
  if (!r.ok || !r.dropped?.length || !r.value) return '';
  const what = r.dropped.length === 2 ? 'Paths and ports are' : r.dropped[0] === 'path' ? 'Paths are' : 'Ports are';
  return `${what} ignored: this rule covers all of ${r.value}.`;
}

/** Does `host` match `pattern` (already normalised)? */
export function matchPattern(pattern: string, host: string): boolean {
  if (!pattern || !host) return false;
  const h = host.toLowerCase().replace(/\.$/, '');
  if (pattern === '*') return true;
  return compile(pattern).test(h);
}

/** First pattern in `list` matching `host`, or undefined. */
export function firstMatch(list: readonly string[], host: string): string | undefined {
  return list.find((p) => matchPattern(p, host));
}

/**
 * The registrable domain ("site") of a host, using the bundled Public Suffix List:
 * www.zdf.de → zdf.de, tvthek.orf.at → orf.at, news.bbc.co.uk → bbc.co.uk,
 * alice.github.io → alice.github.io. IP addresses and single-label hosts are returned as-is.
 * Used for "Pause on this site" / "Run automatically here" and for every off-site check.
 */
export function siteKey(host: string): string {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.startsWith('[') || !h.includes('.')) return h;
  const cached = siteCache.get(h);
  if (cached) return cached;
  const labels = h.split('.');
  const isRule = pslHas();
  // Longest matching public suffix (PSL algorithm: exceptions beat wildcards beat plain rules).
  let suffixLen = 1; // default rule "*"
  for (let i = 0; i < labels.length; i++) {
    const cand = labels.slice(i).join('.');
    if (isRule(`!${cand}`)) {
      suffixLen = labels.length - i - 1;
      break;
    }
    const wildcard = i + 1 < labels.length ? `*.${labels.slice(i + 1).join('.')}` : '';
    if (isRule(cand) || (wildcard && isRule(wildcard))) {
      suffixLen = Math.max(suffixLen, labels.length - i);
      break;
    }
  }
  const key = suffixLen >= labels.length ? h : labels.slice(-(suffixLen + 1)).join('.');
  if (siteCache.size > 2000) siteCache.clear();
  siteCache.set(h, key);
  return key;
}

const siteCache = new Map<string, string>();
let pslSet: Set<string> | null = null;
let pslAsked = 0;
/**
 * Is this a rule of the Public Suffix List ("com", "*.ck", "!www.ck")? Building the set of its
 * 10,000 rules takes 2–3 ms, so the first few hosts of a page are looked up in the text itself
 * (round 10, F10); most small frames and many pages need no more.
 */
function pslHas(): (rule: string) => boolean {
  if (!pslSet && pslAsked++ < 6) return (rule) => PSL_RULES.includes(` ${rule} `) || PSL_RULES.startsWith(`${rule} `) || PSL_RULES.endsWith(` ${rule}`);
  const set = (pslSet ??= new Set(PSL_RULES.split(' ')));
  return (rule) => set.has(rule);
}

/** Same registrable domain? Used for "off-site" link and frame features. */
export function sameSite(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  // A site keeps its last name part: other.com and here.de need no list.
  const last = (h: string) => /([^.]*)\.?$/.exec(h)![1].toLowerCase();
  if (last(a) !== last(b)) return false;
  return siteKey(a) === siteKey(b);
}

function notWeb(raw: string, scheme: string): string {
  const what = /^(chrome|edge|brave|opera|vivaldi|arc|dia|about|chrome-extension|extension)$/.test(scheme)
    ? 'is a browser page, not a website. Winnow never runs on browser pages'
    : scheme === 'mailto'
      ? 'is an email address, not a website'
      : scheme === 'file'
        ? 'is a file on this computer, not a website'
        : 'is not a web address. Only http and https sites can have rules';
  return `“${raw}” ${what}.`;
}

// ------------------------------------------------------------------ display (Unicode names)

/** RFC 3492 punycode decoding of one label's ASCII part (after "xn--"). */
function punyDecode(input: string): string | null {
  const base = 36, tMin = 1, tMax = 26, skew = 38, damp = 700;
  const out: number[] = [];
  let i = 0, n = 128, bias = 72;
  const b = input.lastIndexOf('-');
  for (let j = 0; j < Math.max(b, 0); j++) {
    if (input.charCodeAt(j) >= 0x80) return null;
    out.push(input.charCodeAt(j));
  }
  for (let idx = b > 0 ? b + 1 : 0; idx < input.length; ) {
    const oldi = i;
    for (let w = 1, k = base; ; k += base) {
      if (idx >= input.length) return null;
      const c = input.charCodeAt(idx++);
      const digit = c - 48 < 10 ? c - 22 : c - 65 < 26 ? c - 65 : c - 97 < 26 ? c - 97 : base;
      if (digit >= base) return null;
      i += digit * w;
      const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
      if (digit < t) break;
      w *= base - t;
    }
    const len = out.length + 1;
    let delta = oldi === 0 ? Math.floor((i - oldi) / damp) : (i - oldi) >> 1;
    delta += Math.floor(delta / len);
    let k = 0;
    while (delta > ((base - tMin) * tMax) >> 1) {
      delta = Math.floor(delta / (base - tMin));
      k += base;
    }
    bias = k + Math.floor(((base - tMin + 1) * delta) / (delta + skew));
    n += Math.floor(i / len);
    i %= len;
    if (n > 0x10ffff) return null;
    out.splice(i++, 0, n);
  }
  return String.fromCodePoint(...out);
}

/** A stored pattern as the user should read it: "xn--mnchen-3ya.de" → "münchen.de". */
export function displayPattern(pattern: string): string {
  return pattern
    .split('.')
    .map((l) => (l.startsWith('xn--') ? (punyDecode(l.slice(4)) ?? l) : l))
    .join('.');
}

// ------------------------------------------------------------------ the site-rule editor

export type ListName = 'Always run on' | 'Never run on';

export interface AddPlan {
  /** Patterns to add to this list (stored form), in the order typed. */
  add: string[];
  /** Of `add`, the ones that were on the other list and leave it. */
  moved: string[];
  /** Entries refused, each with a plain reason. */
  errors: string[];
  /** Things the user should know about what was added (dropped paths, a whole ending). */
  notes: string[];
  /** Already there (or covered by an entry that is): nothing to do. */
  already: string[];
  /** `*` is being added: the caller must ask before saving. */
  everySite: boolean;
}

/**
 * Split what was typed or pasted into entries: commas, semicolons and new lines always
 * separate; spaces separate only when every piece looks like a site (has a dot, a scheme or a
 * port, or is "localhost" or "*"), so "not a url" is one entry and is refused as a whole.
 */
export function splitEntries(raw: string): string[] {
  const hard = raw.split(/[,;\n\r]+/).map((x) => x.trim()).filter(Boolean);
  const out: string[] = [];
  for (const part of hard) {
    const words = part.split(/\s+/).filter(Boolean);
    const siteLike = (w: string) => w === '*' || w === 'localhost' || /[.:]/.test(w);
    if (words.length > 1 && words.every(siteLike)) out.push(...words);
    else out.push(part);
  }
  return out;
}

/** Is this pattern (no wildcard) a public suffix on its own: "com", "co.uk", "github.io"? */
export function isPublicSuffix(pattern: string): boolean {
  if (pattern.includes('*') || pattern.startsWith('[') || /^\d+(\.\d+){3}$/.test(pattern) || pattern === 'localhost') return false;
  // A single name part matches every host that ends with it, listed suffix or not.
  return !pattern.includes('.') || pslHas()(pattern);
}

/**
 * What adding `raw` to `list` would do, given the other list. Pure, so the Settings page and
 * the unit tests share it. Duplicates are found case-insensitively (entries are stored in
 * lower case) and in their stored form, so "MÜNCHEN.de" finds "xn--mnchen-3ya.de".
 */
export function planAdd(raw: string, list: readonly string[], other: readonly string[], otherName: ListName): AddPlan {
  const plan: AddPlan = { add: [], moved: [], errors: [], notes: [], already: [], everySite: false };
  const entries = splitEntries(raw);
  if (!entries.length) {
    plan.errors.push(NO_SITE);
    return plan;
  }
  for (const e of entries) {
    const r = normalizePattern(e);
    if (!r.ok || !r.value) {
      plan.errors.push(r.error ?? `“${e}” ${NOT_WEB}`);
      continue;
    }
    const v = r.value;
    const shown = displayPattern(v);
    if (list.includes(v) || plan.add.includes(v)) {
      plan.already.push(`${shown} is already on this list.`);
      continue;
    }
    const cover = v.includes('*') ? undefined : list.find((p) => p !== v && matchPattern(p, v));
    if (cover) {
      plan.already.push(`${shown} is already covered by ${displayPattern(cover)} on this list.`);
      continue;
    }
    plan.add.push(v);
    if (v === '*') plan.everySite = true;
    if (other.includes(v)) {
      plan.moved.push(v);
      plan.notes.push(`Moved ${shown} from “${otherName}” to this list.`);
    }
    const dn = droppedNote(r);
    if (dn) plan.notes.push(`Saved as ${shown}. ${dn}`);
    else if (shown !== e.trim().toLowerCase() && shown !== e.trim() && v !== '*') plan.notes.push(`Saved as ${shown}.`);
    if (isPublicSuffix(v)) plan.notes.push(`${shown} on its own covers every site whose address ends in .${shown}.`);
  }
  return plan;
}

/**
 * The host of an address typed into Settings' "Does this address match?" tester, or why it is
 * not a web address ("not a url", "mailto:a@b.c", "chrome://extensions"; L10).
 */
export function testerHost(raw: string): { host: string; url: string } | { error: string } {
  const t = raw.trim();
  const scheme = foreignScheme(t);
  if (scheme) return { error: notWeb(t, scheme) };
  if (!t || /\s/.test(t)) return { error: `“${t}” ${NOT_WEB}` };
  const url = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    /* below */
  }
  const ok = !!host && (host.startsWith('[') || host.split('.').every((l) => LABEL.test(l)));
  return ok ? { host, url } : { error: `“${t}” ${NOT_WEB}` };
}
