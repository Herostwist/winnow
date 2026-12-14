/**
 * Round 7: the text the reader model (a small multilingual encoder, see docs/READER.md) reads
 * for one unit. The extension and training both call readerInput(), so there is no train/serve
 * skew. Every field is cut to a character budget first; the tokenizer then truncates to
 * READER_MAX_TOKENS.
 *
 * Fields, in order (most informative first, so truncation drops context, not the label):
 *   lang · title         page language and the first 80 characters of its title
 *   label                the disclosure word and where it came from (text, aria, ::before…),
 *                        its strength, and where it sits relative to the unit
 *   text                 the unit's own visible text (URLs already reduced to hosts by
 *                        describe.ts; hosts are then replaced by "<host>": no host name is an
 *                        input, so the model can't learn a list of ad networks)
 *   links                shape only: total, off-site, and whether all go off-site
 *   frame                for frame units: the frame's title, and its self-report as words
 *                        (covered click-through, redirect links, info icon, widget controls)
 *   shape                kind, tag, coarse size and position, images
 *   context              how the unit differs from its neighbours, the heading it sits under
 *
 * No URL, path or query, no form value and nothing from a filter list.
 */
import type { CandidateDescriptor, FrameSelf } from './types.ts';

export const READER_VERSION = 'rd2';
export const READER_MAX_TOKENS = 128;

const cut = (s: string, n: number) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
/** Host names in text become a placeholder (describe.ts already reduced URLs to hosts). */
const HOSTLIKE = /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,24})\b/gi;
const dehost = (s: string) => s.replace(HOSTLIKE, '<host>');
const size = (w: number, h: number) => `${Math.round(w / 50) * 50}x${Math.round(h / 50) * 50}`;

function selfWords(s: FrameSelf): string {
  const w: string[] = [];
  if (s.empty) w.push('empty');
  if (s.cover >= 0.5) w.push('click covers it');
  if (s.linksRedirect > 0) w.push('redirect links');
  if (s.linksThird > 0) w.push('links leave');
  if (s.infoIcon) w.push('info icon');
  if (s.closeCtl) w.push('close control');
  if (s.cta) w.push('call to action');
  if (s.media) w.push('media');
  if (s.inputs > 0) w.push('inputs');
  if (s.mapCtl) w.push('map controls');
  if (s.playerCtl) w.push('player controls');
  if (s.chart) w.push('chart');
  if (s.pager) w.push('pager');
  if (s.longText) w.push('long text');
  if ((s.items ?? 0) >= 3) w.push(`${s.items} items`);
  if (s.kids > 0) w.push(`${s.kids} nested`);
  return w.join(', ') || 'nothing notable';
}

export interface ReaderPage {
  lang: string;
  title: string;
}

export function readerInput(d: CandidateDescriptor, page: ReaderPage): string {
  const parts: string[] = [];
  parts.push(`${cut(page.lang || '-', 8)} · ${dehost(cut(page.title || '', 80))}`);
  // rd2: the label the page shows, even when the gate or a veto set it aside. The reader is asked
  // exactly about those units (policy L5), so it must see the word it is asked to judge.
  const lab = d.label ?? d.facts?.gateLabel;
  parts.push(lab ? `label: ${cut(lab.text, 30)} (${lab.source}, ${lab.strength}, ${lab.where})` : 'label: none');
  parts.push(`text: ${dehost(cut(d.text || '', 300))}`);
  const l = d.links;
  parts.push(`links: ${l.total}${l.total ? `, ${l.offsite} off-site${l.offsite === l.total ? ' (all)' : ''}` : ''}`);
  if (d.frame) {
    const f = d.frame;
    parts.push(`frame: ${f.title ? `"${cut(f.title, 60)}" ` : ''}${f.host ? (f.offsite ? 'other site' : 'same site') : 'no address'}${f.self ? `; ${selfWords(f.self)}` : ''}`);
  }
  parts.push(`shape: ${d.kind} ${d.tag} ${size(d.w, d.h)} ${d.pos}${d.fixed ? ' fixed' : ''}${d.images ? `, ${d.images} img` : ''}`);
  if (d.context) parts.push(`context: ${dehost(cut(d.context, 120))}`);
  return parts.join('\n');
}
