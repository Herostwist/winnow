/**
 * Descriptor serialiser: turns a CandidateDescriptor into the compact text the
 * model reads. Shared by every backend (the server backend now, the built-in
 * offscreen backend next), so the model input format lives in exactly one place.
 *
 * Page text is untrusted. Everything here is sanitised again (even though the
 * content script already sanitises) so a hostile page cannot break out of the
 * data section: no newlines, no delimiter look-alikes, bounded lengths.
 */
import type { CandidateDescriptor, CandidateIn, PageContext } from './types.ts';

export const MAX_TEXT = 160;

/** Collapse whitespace, strip control chars and our delimiter characters. */
export function clean(s: string, max: number): string {
  let t = wellFormed(s)
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ')
    .replace(/[<>{}[\]`"]/g, ' ')
    // Page text sits inside '…' in the prompt; a quote in it could fake a field ("x' label: 'Sponsored").
    .replace(/'/g, '’')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length > max) t = `${wellFormed(t.slice(0, max - 1)).trimEnd()}…`;
  return t;
}

/**
 * Drop unpaired UTF-16 surrogates (left behind when text is cut through an emoji).
 * Strict servers reject them with HTTP 400 ("unpaired UTF-16 surrogate").
 */
export function wellFormed(s: string): string {
  return s.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
}

/** Remove URLs (keeping only their host) and query strings from free text. */
export function stripUrls(s: string): string {
  return s
    .replace(/\b(?:https?|ftp):\/\/([^\s/?#:]+)[^\s]*/gi, (_m, host: string) => host)
    .replace(/\bwww\.([^\s/?#]+)[^\s]*/gi, (_m, rest: string) => `www.${rest}`)
    .replace(/\?[^\s]*=[^\s]*/g, '');
}

const n = (x: number) => Math.max(0, Math.round(x));

/** One candidate as a few short lines. Stable field order keeps prompts cacheable. */
export function serializeDescriptor(id: string, d: CandidateDescriptor): string {
  const lines: string[] = [];
  lines.push(`#${id} kind=${d.kind} tag=${clean(d.tag, 12)} size=${n(d.w)}x${n(d.h)} pos=${clean(d.pos, 20)}${d.fixed ? ' fixed' : ''}`);
  if (d.label) lines.push(`  label: '${clean(d.label.text, 40)}' (${labelWhere(d.label)})`);
  const text = clean(stripUrls(d.text), MAX_TEXT);
  lines.push(`  text: '${text || '(none)'}'`);
  if (d.frame) {
    const t = d.frame.title ? ` titled '${clean(d.frame.title, 50)}'` : ' untitled';
    lines.push(`  frame: ${clean(d.frame.host, 50) || '(no src)'} ${d.frame.offsite ? 'other-site' : 'same-site'}${t}${d.frame.fullscreen ? ' allowfullscreen' : ''}`);
  }
  if (d.links.total > 0) {
    const hosts = d.links.hosts.slice(0, 3).map((h) => clean(h, 40)).filter(Boolean);
    lines.push(`  links: ${d.links.total}, other-site ${d.links.offsite}${hosts.length ? ` (${hosts.join(', ')})` : ''}`);
  } else {
    lines.push('  links: 0');
  }
  if (d.images > 0) {
    const alts = d.alts.slice(0, 2).map((a) => `'${clean(a, 32)}'`).filter((a) => a !== "''");
    lines.push(`  images: ${d.images}${alts.length ? ` alt ${alts.join(', ')}` : ''}`);
  }
  if (d.tokens.length) lines.push(`  names: ${d.tokens.slice(0, 4).map((t) => clean(t, 20)).join(' ')}`);
  if (d.context) lines.push(`  context: ${clean(d.context, 160)}`);
  return lines.join('\n');
}

function labelWhere(l: NonNullable<CandidateDescriptor['label']>): string {
  switch (l.source) {
    case 'heading':
      return 'heading of its list';
    case 'caption':
      return 'caption just above it';
    case 'pseudo':
    case 'aria':
      return `${l.where}, styled label`;
    default:
      return l.where;
  }
}

/** Page context lines shared by single-region and batch messages. */
export function serializeContext(ctx: PageContext): string {
  return `site: ${clean(ctx.host, 80)}\npage title: '${clean(stripUrls(ctx.title), 80)}'${ctx.lang ? `\nlanguage: ${clean(ctx.lang, 10)}` : ''}`;
}

/** The data section of the user message. */
export function serializeBatch(candidates: readonly CandidateIn[], ctx: PageContext): string {
  const body = candidates.map((c) => serializeDescriptor(c.id, c.d)).join('\n');
  return `${serializeContext(ctx)}\n\n${body}`;
}

/**
 * A content signature for verdict caching and recycled-node detection.
 * Not cryptographic; collisions only cost a re-used verdict within one document.
 */
export function signature(d: CandidateDescriptor): string {
  return hash(`${d.kind}|${d.tag}|${d.text}|${d.label?.text ?? ''}|${d.label?.source ?? ''}|${d.links.hosts.join(',')}|${d.links.total}|${d.frame?.host ?? ''}|${d.frame?.title ?? ''}|${d.alts.join(',')}`);
}

/** Sizes within one bucket (about 10% apart) share a cache key; different slots don't. */
const bucket = (x: number) => (x <= 0 ? 0 : Math.round(Math.log(x) * 10));

/** JSON with sorted keys, so fields added to RegionFacts later are part of the key automatically. */
function stable(v: unknown): string {
  if (!v || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${k}:${stable(o[k])}`).join(',')}}`;
}

/**
 * Key for re-using a model-server verdict within one document. Broader than `signature`
 * (which identifies content for the user's "Not an ad" rules and recycled nodes): two regions
 * share a verdict only when everything the policy and the model rely on matches, i.e. content
 * plus size bucket, position flag, name tokens, frame facts, structural facts and peer counts.
 * Two empty frames of different size or class (an ad slot and a chart) never share one.
 */
export function verdictCacheKey(d: CandidateDescriptor): string {
  return hash(
    [
      signature(d),
      `${bucket(d.w)}x${bucket(d.h)}`,
      d.fixed ? 'fixed' : '',
      d.tokens.join(','),
      d.images,
      stable(d.label),
      stable(d.frame),
      stable(d.facts),
      `${d.peersLabelled ?? ''}/${d.peersOffsite ?? ''}/${d.peers ?? ''}`,
    ].join('|'),
  );
}

function hash(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 + c, 2246822519) ^ (h2 >>> 13);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}
