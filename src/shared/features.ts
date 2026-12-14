/**
 * Descriptor → features for the built-in classifier.
 *
 * The ONE place that turns a CandidateDescriptor into model input for the built-in model.
 * Training (training/train/featurize.mjs runs this file in Node) and the extension (the
 * service worker) both call it, so there is no train/serve skew; a parity test checks that
 * the shipped JS scorer reproduces the Python-trained probabilities exactly.
 *
 * Inputs are the descriptor the content script builds (src/content/describe.ts) and the page
 * context. Nothing here comes from a filter list: the word lists below are hand-written
 * ordinary vocabulary for "advert / sponsored / buy" in several languages. Ad-serving hosts
 * are never listed and are not model inputs (tokenOpts hosts:false). Pieces of class names
 * are (hashed into buckets): the trees learned from data that some pieces go with ads, and
 * some of those pieces are vendor prefixes (Taboola's "trc", Outbrain's "ob"). Nothing lists
 * them; they are learned, like any other class-name piece. See README "What the model sees".
 *
 * If you change anything here, re-run the training pipeline (docs/TRAINING.md) and bump
 * FEATURE_VERSION: the weights file records the version it was trained with and the backend
 * refuses a mismatch.
 */
import { classifyLabel } from './labels.ts';
import { forbidden, permitted } from './policy.ts';
import type { CandidateDescriptor, PageContext } from './types.ts';

export const FEATURE_VERSION = 'wf5';
export const HASH_BITS = 18;
const MASK = (1 << HASH_BITS) - 1;

const KINDS = ['iframe', 'card', 'odd-card', 'overlay', 'banner', 'labelled', 'link-block'] as const;
const TAGS = ['div', 'a', 'li', 'article', 'section', 'aside', 'iframe', 'ins', 'span', 'figure', 'header', 'footer', 'ul', 'img', 'amp-ad'] as const;
const VERT = ['top', 'upper', 'middle', 'lower', 'bottom'] as const;
const HORIZ = ['left', 'center', 'right', 'full'] as const;
const SOURCES = ['own', 'pseudo', 'aria', 'caption', 'heading'] as const;
const WHERE = ['top', 'bottom', 'inside', 'attribute'] as const;
const EMBEDS = ['ad', 'media', 'social', 'map', 'comments', 'other'] as const;
const PRULES = ['P1', 'P2', 'P3', 'P4'] as const;
const IAB: [number, number][] = [[300, 250], [728, 90], [160, 600], [300, 600], [320, 50], [320, 100], [970, 90], [970, 250], [336, 280], [468, 60], [120, 600], [250, 250], [300, 50], [300, 100], [234, 60], [180, 150]];

/** "Advert / sponsored" vocabulary as it appears in running text (not only as a badge). */
const DISCLOSURE_TEXT =
  /(^|[^\p{L}])(advertisement|advertising|advert|ad|ads|sponsored|sponsor|promoted|paid|partner content|anzeige|werbung|gesponsert|publicit[ée]|sponsoris[ée]e?|publicidad|patrocinad[oa]|anuncio|publicidade|pubblicit[àa]|sponsorizzat[oa]|in collaborazione con|contenuto sponsorizzato|contenido patrocinado|conte[úu]do patrocinado|publireportage|werbeanzeige|materia[łl]y? promocyjn[ey]|materia[łl]y? partnera|artyku[łl] partnera|tre[śs][ćc] zewn[ęe]trzna|sponsrat|betalt samarbete|materia[łl]y? sponsorowan[ey]|artyku[łl] sponsorowany|tre[śs][ćc] sponsorowana|wsp[óo][łl]praca reklamowa|advertentie|gesponsord|reklama|sponsorowane|annons|sponsrad|реклама)([^\p{L}]|$)|広告|スポンサー|プロモーション|赞助|广告|광고/iu;
/** "PR" (Japanese and German sites use it as a disclosure) only as a standalone capitalised word. */
const PR = /(^|[^A-Za-z])PR([^A-Za-z]|$)/;
/**
 * Ad words inside class/id names. Plain vocabulary, plus "dfp" and "gpt": the names of
 * Google's ad-serving libraries (DoubleClick for Publishers, Google Publisher Tag), which
 * publishers put in slot ids ("div-gpt-ad-…"). They are the only product names here; the
 * shipped model was trained with them, so removing them means retraining.
 */
const ADLIKE_NAME = /(^|[^a-z0-9])(ad|ads|adv|advert\w*|adslot\w*|adunit\w*|ad-?container|ad-?wrap\w*|sponsor\w*|promoted|native-?ad\w*|banner-?ad\w*|dfp|gpt|pubblicit\w*|werbung|anzeige\w*|publicit\w*|reklam\w*|annons\w*|koukoku)([^a-z0-9]|$)/i;
/** Commercial call-to-action words (buy, shop, learn more, install…) in several languages. */
const CTA =
  /(^|[^\p{L}])(shop now|buy now|learn more|sign up|get started|order now|book now|install|download now|free trial|get offer|see offer|apply now|get quote|kaufen|jetzt|mehr erfahren|angebot|acheter|en savoir plus|découvrir|comprar|saber más|ver oferta|acquista|scopri di più|scopri|offerta|bestel|koop|kup teraz|köp|comprar agora|saiba mais)([^\p{L}]|$)|詳しくは|購入|今すぐ|無料/iu;
const PRICE = /([$€£¥]\s?\d|\d\s?(€|eur|usd|zł|kr|円)\b|\d+\s?%\s?(off|rabatt|de réduction|de descuento|di sconto)|\bfree shipping\b)/i;

export const DENSE_NAMES: string[] = [
  ...KINDS.map((k) => `kind_${k}`),
  ...TAGS.map((t) => `tag_${t}`),
  'tag_other',
  ...VERT.map((v) => `vert_${v}`),
  ...HORIZ.map((h) => `horiz_${h}`),
  'fixed',
  'logw', 'logh', 'aspect', 'area_vp', 'iab_exact', 'iab_near',
  'f_adSize', 'f_adName', 'f_inArticle', 'f_linkList', 'f_dialog', 'f_form', 'f_player',
  'f_offsiteHosts', 'f_siteTargets', 'f_textLen', 'f_frameShare', 'f_labelUnit', 'f_labelContainer',
  'label', 'label_strong', ...SOURCES.map((s) => `lsrc_${s}`), ...WHERE.map((w) => `lwhere_${w}`), 'label_affiliate',
  'log_links', 'log_offsite', 'offsite_frac', 'n_hosts', 'links_zero',
  'frame', 'frame_offsite', 'frame_nosrc', 'frame_titled', ...EMBEDS.map((e) => `embed_${e}`), 'frame_fullscreen',
  'log_images', 'n_alts', 'n_tokens', 'name_adlike', 'name_sponsor',
  'text_empty', 'text_disclosure_start', 'text_disclosure_any', 'text_cta', 'text_price', 'text_label_inline', 'alt_disclosure',
  'ctx_list', 'ctx_peers', 'peers_labelled_frac', 'peers_offsite_frac', 'peers_labelled_any', 'ctx_only_labelled', 'ctx_markup_differs',
  'ctx_links_out_alone', 'ctx_links_out_like', 'ctx_heading', 'ctx_heading_label',
  'ctx_in_sidebar', 'ctx_in_article', 'ctx_in_header', 'ctx_in_footer', 'ctx_in_section', 'ctx_in_page',
  'ctx_before_paragraph', 'ctx_after_paragraph',
  ...PRULES.map((p) => `permit_${p}`), 'permit_none',
  'title_host_word',
];

const ln = Math.log;
const b = (x: unknown) => (x ? 1 : 0);

export function dense(d: CandidateDescriptor, ctx?: Partial<PageContext>): number[] {
  const f: number[] = [];
  for (const k of KINDS) f.push(b(d.kind === k));
  const tag = String(d.tag || '').toLowerCase();
  for (const t of TAGS) f.push(b(tag === t));
  f.push(b(!(TAGS as readonly string[]).includes(tag)));
  const [vert = '', horiz = ''] = String(d.pos || '').split('-');
  for (const v of VERT) f.push(b(vert === v));
  for (const h of HORIZ) f.push(b(horiz === h));
  f.push(b(d.fixed));
  const w = Math.max(1, d.w || 1);
  const h = Math.max(1, d.h || 1);
  f.push(ln(w) / 7, ln(h) / 7, ln(w / h) / 3, Math.min(3, (w * h) / (1360 * 900)));
  const iabD = Math.min(...IAB.map(([a, c]) => Math.abs(w - a) / a + Math.abs(h - c) / c));
  f.push(b(iabD < 0.04), b(iabD < 0.15));
  const fa = d.facts;
  f.push(b(fa?.adSize), b(fa?.adName), b(fa?.inArticle), b(fa?.linkList), b(fa?.dialog), b(fa?.form), b(fa?.player));
  f.push(Math.log1p(fa?.offsiteHosts ?? 0) / 2, Math.log1p(fa?.siteTargets ?? 0) / 3, Math.log1p(fa?.textLen ?? d.text.length) / 6, fa?.frameShare ?? 1);
  // The region owns a strong disclosure label (its unit), or holds a labelled item among other content.
  f.push(b(fa?.labelUnit), b(fa?.labelContainer));
  const l = d.label;
  f.push(b(l), b(l?.strength === 'strong'));
  for (const s of SOURCES) f.push(b(l?.source === s));
  for (const wh of WHERE) f.push(b(l?.where === wh));
  f.push(b(l?.text === 'affiliate disclosure'));
  const tot = d.links?.total ?? 0;
  const off = d.links?.offsite ?? 0;
  f.push(Math.log1p(tot) / 4, Math.log1p(off) / 4, tot ? off / tot : 0, (d.links?.hosts?.length ?? 0) / 3, b(tot === 0));
  const fr = d.frame;
  f.push(b(fr), b(fr?.offsite), b(fr && !fr.host), b(fr?.title));
  for (const e of EMBEDS) f.push(b(fr?.embed === e));
  f.push(b(fr?.fullscreen));
  const names = (d.tokens ?? []).join(' ');
  const namesSplit = names.replace(/([a-z])([A-Z])/g, '$1 $2');
  f.push(Math.log1p(d.images ?? 0) / 3, (d.alts?.length ?? 0) / 3, (d.tokens?.length ?? 0) / 6, b(ADLIKE_NAME.test(names) || ADLIKE_NAME.test(namesSplit)), b(/sponsor|promot|native|partner|commercial|paid/i.test(names)));
  const txt = d.text || '';
  const head = txt.slice(0, 40);
  f.push(b(!txt.trim()), b(DISCLOSURE_TEXT.test(head) || PR.test(head)), b(DISCLOSURE_TEXT.test(txt)), b(CTA.test(txt)), b(PRICE.test(txt)), b(inlineLabel(txt)), b((d.alts ?? []).some((a) => DISCLOSURE_TEXT.test(a))));
  const c = d.context || '';
  const peers = d.peers ?? 0;
  f.push(
    b(/list items|items in a list/.test(c)),
    Math.log1p(peers) / 3,
    peers ? (d.peersLabelled ?? 0) / peers : 0,
    peers ? (d.peersOffsite ?? 0) / peers : 0,
    b((d.peersLabelled ?? 0) > 0),
    b(/only item with a disclosure label/.test(c)),
    b(/markup differs/.test(c)),
    b(/links leave the site while the other items/.test(c)),
    b(/like the other items, it links to other sites/.test(c)),
    b(/under heading/.test(c)),
    b(headingLabel(c)),
    b(/inside sidebar|inside aside/.test(c)),
    b(/inside article/.test(c)),
    b(/inside header/.test(c)),
    b(/inside footer/.test(c)),
    b(/inside a section/.test(c)),
    b(/inside page/.test(c)),
    b(/before: paragraph/.test(c)),
    b(/after: paragraph/.test(c)),
  );
  const p = permitted(d)?.[0];
  for (const r of PRULES) f.push(b(p === r));
  f.push(b(!p));
  // The page's own name in the region text ("More from The Daily Herald"): a house promo cue.
  const site = String(ctx?.host ?? '').replace(/^www\./, '').split('.')[0] ?? '';
  f.push(b(site.length >= 4 && txt.toLowerCase().includes(site.toLowerCase())));
  return f;
}

// wf5 was trained before disclosure detection was tightened. A short
// "Sponsored …" or "Promoted …" phrase supplied a text feature even if
// it was only a heading. Do not reintroduce that match into classifyLabel.
// Only the full, stricter detector can establish ownership of a placement.
const WF5_PREFIX = /^(?:sponsored|promoted)\s/i;
export function inlineLabel(t: string, strict = false): boolean {
  // A badge that landed in the text excerpt: "Sponsored · Acme" / "Acme · Anzeige".
  const parts = t.split(/\s*[·•|]\s*|\s{2,}/).slice(0, 4);
  return parts.some((x) => x.length <= 30 && (!!classifyLabel(x) || (!strict && WF5_PREFIX.test(x.trim()))));
}

function headingLabel(c: string): boolean {
  const m = /under heading '([^']*)'/.exec(c) ?? /under heading ’([^’]*)’/.exec(c);
  return !!(m && classifyLabel(m[1] ?? ''));
}

export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const SECOND = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'ne', 'or', 'go', 'gob', 'edu']);
/** Approximate registrable domain (good enough for hashing; the PSL is not needed here). */
export function regDomain(host: string): string {
  const p = String(host || '').toLowerCase().split('.').filter(Boolean);
  if (p.length <= 2) return p.join('.');
  const sl = p[p.length - 2]!;
  return (sl.length <= 3 && SECOND.has(sl) ? p.slice(-3) : p.slice(-2)).join('.');
}

const WORD = /[\p{L}\p{N}]+/gu;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
function words(s: string | undefined | null): string[] {
  return String(s ?? '').toLowerCase().normalize('NFKC').match(WORD) ?? [];
}
function pieces(t: string): string[] {
  return String(t)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((x) => x && x.length <= 20);
}

/**
 * Which raw-name tokens the model sees. Class/id names and host names can act like a learned
 * block list (a vendor's class prefix, an ad server's domain), so the shipped weights record
 * which set they were trained with and the extension computes the same set:
 *  - cls 'all': full class/id tokens, their pieces and character 4-grams;
 *    'pieces': only the word pieces ("sponsored", "promo", "card"); 'none': no class/id tokens.
 *  - hosts false: frame and link hosts are reduced to "same site" / "other site".
 * Generic facts derived from names (the dense "ad-like name" flag) are kept either way.
 */
export interface TokenOpts {
  cls: 'all' | 'pieces' | 'none';
  hosts: boolean;
}
export const ALL_TOKENS: TokenOpts = { cls: 'all', hosts: true };

/** Hashed sparse tokens: Map<bucket, count>. */
export function tokens(d: CandidateDescriptor, ctx?: Partial<PageContext>, opts: TokenOpts = ALL_TOKENS): Map<number, number> {
  const t: string[] = [];
  t.push(`k:${d.kind}`, `tag:${d.tag}`, `pos:${d.pos}`, `k+pos:${d.kind}|${d.pos}`);
  if (opts.cls !== 'none')
    for (const tok of d.tokens ?? []) {
      if (opts.cls === 'all') t.push(`hf:${String(tok).toLowerCase().slice(0, 30)}`);
      for (const p of pieces(tok)) {
        t.push(`h:${p}`);
        const g = `<${p}>`;
        if (opts.cls === 'all' && g.length > 4) for (let j = 0; j + 4 <= g.length; j++) t.push(`hc:${g.slice(j, j + 4)}`);
      }
    }
  const self = regDomain(ctx?.host ?? '');
  if (d.frame) {
    if (d.frame.host) {
      const r = regDomain(d.frame.host);
      t.push(r === self ? 'fh:self' : opts.hosts ? `fh:${r}` : 'fh:other');
      if (opts.hosts) for (const p of d.frame.host.split('.').slice(0, -2)) if (!/\d{3}|[0-9a-f]{12}/.test(p)) t.push(`fhp:${p}`);
    } else t.push('fh:none');
    for (const w of words(d.frame.title)) t.push(`ftw:${w}`);
  }
  for (const hst of d.links?.hosts ?? []) {
    const r = regDomain(hst);
    t.push(r === self ? 'lh:self' : opts.hosts ? `lh:${r}` : 'lh:other');
  }
  if (d.label) {
    t.push(`lab:${d.label.text}`, `labsrc:${d.label.source}|${d.label.strength}`);
    for (const w of words(d.label.text)) t.push(`labw:${w}`);
  }
  for (const a of d.alts ?? []) for (const w of words(a).slice(0, 8)) t.push(`alt:${w}`);
  addText(t, 'w', d.text, 40);
  // The context line is generated by our own code: its words are a fixed vocabulary.
  const heading = /under heading '([^']*)'/.exec(d.context ?? '')?.[1] ?? '';
  for (const w of words(heading).slice(0, 8)) t.push(`hd:${w}`);
  for (const w of words((d.context ?? '').replace(/under heading '[^']*'/, ''))) if (!/^\d+$/.test(w)) t.push(`cx:${w}`);
  const m = new Map<number, number>();
  for (const x of t) {
    const k = fnv1a(x) & MASK;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

function addText(t: string[], pre: string, s: string, max: number): void {
  const tw = words(s).slice(0, max);
  for (let i = 0; i < tw.length; i++) {
    const w = tw[i]!;
    if (CJK.test(w)) {
      // No spaces between words: character bigrams stand in for words.
      for (let j = 0; j + 2 <= Math.min(w.length, 40); j++) t.push(`${pre}2:${w.slice(j, j + 2)}`);
      continue;
    }
    t.push(`${pre}:${w}`);
    if (i) t.push(`${pre}b:${tw[i - 1]}_${w}`);
    const g = `<${w}>`;
    if (g.length > 5) for (let j = 0; j + 4 <= g.length; j++) t.push(`${pre}c:${g.slice(j, j + 4)}`);
  }
}

/** Regions the F-rules settle are never shown to the model. Exposed for training filters. */
export function forbiddenRule(d: CandidateDescriptor): string | null {
  return forbidden(d)?.[0] ?? null;
}
