/**
 * Round 7: merging a frame's self-description with what its nested frames reported.
 * An ad creative usually sits two to four frames deep (a slot frame, an ad server's frame,
 * the creative's own document), so the frame the page shows is described by the whole chain.
 * Pure functions; used by the service worker (merge) and by both sides' tests.
 */
import type { FrameSelf } from './types.ts';

export interface StoredSelf {
  self: FrameSelf;
  /** Child frames' tokens with the share of this frame's viewport each covers (0–1). */
  kids: { token: string; share: number }[];
}

const BOOLS = ['xParent', 'xTop', 'blank', 'infoIcon', 'closeCtl', 'cta', 'media', 'password', 'mapCtl', 'playerCtl', 'chart', 'pager', 'longText', 'empty'] as const;
const NUMS = ['depth', 'elements', 'textLen', 'cover', 'links', 'linksThird', 'linksRedirect', 'inputs'] as const;

/** A report from a content script, checked field by field (the service worker trusts no shape). */
export function cleanSelf(x: unknown): FrameSelf | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  const out = { kids: 0 } as FrameSelf;
  for (const k of BOOLS) out[k] = o[k] === true;
  if (o.staticOffer === true) out.staticOffer = true;
  if (o.disclosedOffer === true) out.disclosedOffer = true;
  if (o.loadingContent === true) out.loadingContent = true;
  if (o.independentContent === true) out.independentContent = true;
  if (o.staticBanner === true) out.staticBanner = true;
  if (o.disclosedClick === true) out.disclosedClick = true;
  const it = Number(o.items);
  if (Number.isFinite(it) && it >= 0) out.items = Math.min(it, 1e4);
  if (o.early === true) out.early = true;
  if (out.early && o.quiet === true) out.quiet = true;
  const ls = Number(o.linksSite);
  if (Number.isFinite(ls) && ls >= 0) out.linksSite = Math.min(ls, 1e7);
  for (const k of NUMS) {
    const v = Number(o[k]);
    if (!Number.isFinite(v) || v < 0) return null;
    out[k] = Math.min(v, k === 'cover' ? 1 : 1e7);
  }
  return out;
}

/** Merge a frame's own report with its descendants' (depth-limited, cycle-safe). */
export function mergeSelf(token: string, get: (t: string) => StoredSelf | undefined, maxDepth = 5, seen = new Set<string>()): FrameSelf | undefined {
  const own = get(token);
  if (!own || seen.has(token)) return undefined;
  seen.add(token);
  const m: FrameSelf = { ...own.self, kids: 0 };
  if (maxDepth <= 0) return m;
  let allKidsEmpty = true;
  for (const k of own.kids) {
    const c = mergeSelf(k.token, get, maxDepth - 1, seen);
    if (!c) continue;
    m.kids += 1 + c.kids;
    const share = Math.max(0, Math.min(1, k.share));
    m.elements += c.elements;
    m.textLen += c.textLen;
    // A creative covering its own frame covers this one as far as that frame does.
    m.cover = Math.max(m.cover, c.cover * share);
    m.links += c.links;
    m.linksThird += c.linksThird;
    m.linksRedirect += c.linksRedirect;
    if (c.items !== undefined && share >= 0.5) m.items = Math.max(m.items ?? 0, c.items);
    if (c.linksSite !== undefined) m.linksSite = (m.linksSite ?? 0) + c.linksSite;
    if (c.loadingContent && share >= 0.2) m.loadingContent = true;
    if (c.independentContent) m.independentContent = true;
    m.inputs += c.inputs;
    for (const f of ['infoIcon', 'closeCtl', 'cta', 'password', 'mapCtl', 'playerCtl', 'chart', 'pager', 'longText'] as const) m[f] ||= c[f];
    // Media in a child that fills a real part of this frame counts as this frame's media.
    if (c.media && share >= 0.2) m.media = true;
    // Early as a whole if any part is; quiet only if every early part is.
    if (c.early) {
      m.quiet = !!c.quiet && (!m.early || !!m.quiet);
      m.early = true;
    }
    if (!c.empty) allKidsEmpty = false;
  }
  // Empty only if nothing here and nothing below shows anything.
  m.empty = own.self.empty && allKidsEmpty;
  return m;
}

/** Any control that marks a widget (a map, a player, a form, a chart, a document). */
export function selfWidget(s: FrameSelf): boolean {
  return s.inputs > 0 || s.password || s.mapCtl || s.playerCtl || s.chart || s.pager || s.longText;
}

/** Feature names for the frame model (src/shared/frameModel.ts); order is part of the weights. */
export const SELF_NAMES = [
  's_depth', 's_xParent', 's_xTop', 's_blank', 's_elementsLog', 's_textLog', 's_cover', 's_linksLog', 's_linksThird', 's_linksRedirect',
  's_thirdShare', 's_redirectShare', 's_infoIcon', 's_closeCtl', 's_cta', 's_media', 's_inputs', 's_password', 's_mapCtl', 's_playerCtl',
  's_chart', 's_pager', 's_longText', 's_empty', 's_kids', 's_widget',
] as const;

export function selfVector(s: FrameSelf): number[] {
  const b = (x: boolean) => (x ? 1 : 0);
  const lg = (x: number) => Math.log1p(Math.max(0, x));
  return [
    s.depth, b(s.xParent), b(s.xTop), b(s.blank), lg(s.elements), lg(s.textLen), s.cover, lg(s.links), s.linksThird, s.linksRedirect,
    s.links ? s.linksThird / s.links : 0, s.links ? s.linksRedirect / s.links : 0, b(s.infoIcon), b(s.closeCtl), b(s.cta), b(s.media), s.inputs, b(s.password), b(s.mapCtl), b(s.playerCtl),
    b(s.chart), b(s.pager), b(s.longText), b(s.empty), s.kids, b(selfWidget(s)),
  ];
}
