/**
 * Round 7: the frame model's features. A frame region is described by its shape on the page
 * (size, slot name, caption, how much of the region the frame fills) and by what the frame
 * reports about itself and its nested frames (src/content/frameSelf.ts, merged by
 * src/shared/frameSelf.ts): a click-through covering the creative, links that leave through a
 * click redirect, the ad-info corner icon, or the controls of a map, player, chart or form.
 *
 * Training (training/frames/featurize.mjs runs this file in Node) and the extension both call
 * frameVector, so there is no train/serve skew. Nothing here comes from a filter list; no host
 * name is an input.
 */
import { selfVector, SELF_NAMES, selfWidget } from './frameSelf.ts';
import type { CandidateDescriptor } from './types.ts';

export const FRAME_VERSION = 'fr1';

const SHAPE_NAMES = [
  'f_wLog', 'f_hLog', 'f_aspect', 'f_adSize', 'f_adName', 'f_frameShare', 'f_offsite', 'f_noHost', 'f_embedAd', 'f_embedOther',
  'f_fullscreen', 'f_label', 'f_labelStrong', 'f_ownTextLog', 'f_linksLog', 'f_offsiteShare', 'f_images', 'f_inArticle', 'f_vert', 'f_gate',
  'f_hasSelf', 'f_pAd',
] as const;

export const FRAME_NAMES: readonly string[] = [...SHAPE_NAMES, ...SELF_NAMES];

const VERT = ['top', 'upper', 'middle', 'lower', 'bottom'];

/** pAd: the built-in region model's probability for the same region (-1 when not asked). */
export function frameVector(d: CandidateDescriptor, pAd = -1): number[] {
  const fr = d.frame;
  const f = d.facts;
  const lg = (x: number) => Math.log1p(Math.max(0, x));
  const b = (x: unknown) => (x ? 1 : 0);
  const ownText = Math.max(0, (f?.textLen ?? d.text.length) - (d.label?.text.length ?? 0));
  const shape = [
    lg(d.w), lg(d.h), d.h > 0 ? Math.min(20, d.w / d.h) : 0, b(f?.adSize), b(f?.adName), f?.frameShare ?? 1, b(fr?.offsite), b(fr && !fr.host),
    b(fr?.embed === 'ad'), b(fr?.embed && fr.embed !== 'ad'), b(fr?.fullscreen), b(d.label), b(d.label?.strength === 'strong'), lg(ownText),
    lg(d.links.total), d.links.total ? d.links.offsite / d.links.total : 0, Math.min(d.images, 20), b(f?.inArticle),
    Math.max(0, VERT.indexOf(d.pos.split('-')[0] ?? '')), f?.gate ?? -1, b(fr?.self), pAd,
  ];
  const self = fr?.self ? selfVector(fr.self) : SELF_NAMES.map(() => -1);
  return [...shape, ...self];
}

/**
 * What the frame itself shows, before any model: a creative (a click-through covering most of
 * it that leaves the site, directly or through a click redirect) with no widget controls.
 * Not by itself a reason to hide; it lifts the "untitled frame, shape alone" guard (policy.ts).
 */
export function selfCreative(d: CandidateDescriptor): boolean {
  const s = d.frame?.self;
  if (!s || s.empty || selfWidget(s)) return false;
  return s.cover >= 0.5 && (s.linksThird > 0 || s.linksRedirect > 0);
}

/** A frame that reports widget controls (inputs, map tiles, player controls, a chart, pages, long text). */
export function selfIsWidget(d: CandidateDescriptor): boolean {
  const s = d.frame?.self;
  return !!s && selfWidget(s);
}
