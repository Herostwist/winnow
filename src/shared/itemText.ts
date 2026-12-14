// How a correction names the item it is about, in Settings → Your corrections (round 7, tester
// item: a "Not an ad" on a sponsored brand strip was listed as the strip's title twice over, cut
// mid-word, with no word on what it was). The name is: the kind of unit ("Sponsored strip",
// "Ad frame"), then its own words with repeated phrases collapsed and cut at a word boundary, then
// the advertiser when the unit names one (an off-site link host, or a short brand-like image alt).
import type { CandidateDescriptor } from './types.ts';

/** "a b c a b c d" → "a b c d": a phrase repeated straight after itself is kept once. */
export function collapseRepeats(s: string): string {
  let w = s.replace(/\s+/g, ' ').trim().split(' ');
  for (let changed = true; changed; ) {
    changed = false;
    for (let k = Math.floor(w.length / 2); k >= 1 && !changed; k--) {
      for (let i = 0; i + 2 * k <= w.length; i++) {
        if (w.slice(i, i + k).join(' ').toLowerCase() === w.slice(i + k, i + 2 * k).join(' ').toLowerCase() && (k > 1 || /[\p{L}]{3}/u.test(w[i]!))) {
          w = [...w.slice(0, i + k), ...w.slice(i + 2 * k)];
          changed = true;
          break;
        }
      }
    }
  }
  return w.join(' ');
}

/** At most `max` characters, cut at a word boundary, with an ellipsis when cut. */
export function cutWords(s: string, max = 60): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max / 3 ? cut.slice(0, sp) : cut).replace(/[\s,;:·–-]+$/, '')}…`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Where on the page, in words: "top of page", "right-hand side" (from the descriptor's `pos`). */
export function placeWords(pos: string | undefined): string {
  if (!pos) return '';
  if (/^top/.test(pos)) return 'top of page';
  if (/bottom/.test(pos)) return 'bottom of page';
  if (/right/.test(pos)) return 'right-hand side';
  if (/left/.test(pos)) return 'left-hand side';
  return '';
}

export function unitKind(d: CandidateDescriptor): string {
  if (d.frame) return 'Advert slot';
  const label = d.label?.text?.replace(/\s+/g, ' ').trim();
  const word = label && label.length <= 24 ? cap(label.toLowerCase()) : 'Ad';
  const shape = d.images >= 3 && d.w > 2.2 * d.h ? 'strip' : d.images >= 2 || d.links.total >= 3 ? 'block' : d.images === 0 && d.links.total >= 1 ? 'link' : 'item';
  return `${word} ${shape}`;
}

export function advertiser(d: CandidateDescriptor, site = ''): string {
  const off = d.links.hosts.find((h) => h && !(site && (h === site || h.endsWith(`.${site}`))));
  if (off && d.links.offsite > 0) return off.replace(/^www\./, '');
  const alt = d.alts.map((a) => a.replace(/\s+/g, ' ').trim()).find((a) => a.length >= 2 && a.length <= 30 && a.split(' ').length <= 3 && !/logo|image|photo|icon|banner|sponsored|advert/i.test(a));
  return alt ?? '';
}

/** "Sponsored strip · 2026 Deep Bass Bluetooth 5.4 Earbuds (Soundcore)" */
export function correctionText(d: CandidateDescriptor, site = '', max = 60): string {
  const kind = unitKind(d);
  const label = (d.label?.text ?? '').trim();
  let words = collapseRepeats(d.text || d.frame?.title || '');
  // The label in any case ("ADVERTISEMENT" for "advertisement") is not the unit's own words.
  if (label) words = collapseRepeats(words.replace(new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' '));
  words = words.replace(/\s+/g, ' ').trim();
  const by = advertiser(d, site);
  const own = words ? cutWords(words, max) : d.frame?.host ? d.frame.host : '';
  const tail = by && !own.toLowerCase().includes(by.toLowerCase()) ? ` (${by})` : '';
  // A slot with no words of its own (an "ADVERTISEMENT" frame) is told apart by where it is
  // and its size: "Advert slot, top of page, 970×250" (reviewer, M10).
  if (!words || (d.frame && !d.text)) {
    const where = [placeWords(d.pos), d.w && d.h ? `${Math.round(d.w)}×${Math.round(d.h)}` : ''].filter(Boolean).join(', ');
    const from = tail || (d.frame?.host ? ` (${d.frame.host.replace(/^www\./, '')})` : '');
    return `${kind}${where ? `, ${where}` : ''}${from}`;
  }
  return `${kind} · ${own}${tail}`;
}

/**
 * What the user hid with "Hide something Winnow missed", named by what it is, not as an
 * advert: "Headline: Harbour town votes to restore…", "Dialog: Join our newsletter",
 * "Button: Close", "Picture, right-hand side, 300×250".
 */
export function pickedText(p: { kind: string; heading?: string; words?: string; w: number; h: number; place?: string }, max = 60): string {
  const words = cutWords(collapseRepeats((p.heading || p.words || '').replace(/\s+/g, ' ').trim()), max);
  if (words) return `${p.kind}: ${words}`;
  const where = [p.place, p.w && p.h ? `${Math.round(p.w)}×${Math.round(p.h)}` : ''].filter(Boolean).join(', ');
  return where ? `${p.kind}, ${where}` : p.kind;
}

/** For corrections saved before round 7 (raw text): collapse repeats and cut at a word boundary. */
export function tidyStoredText(s: string, max = 60): string {
  const t = s.replace(/\s+/g, ' ').trim();
  // Saved before round 7 as a bare tag name ("dialog", "div") or a button's capitals ("CLOSE").
  if (/^(dialog|div|section|aside|span|a|img|iframe|button|form|nav|header|footer|li|ul|p)$/.test(t)) return `${t === 'div' || t === 'span' || t === 'section' ? 'Section' : t === 'a' ? 'Link' : t === 'img' ? 'Picture' : cap(t)} (saved without a description)`;
  if (/^[A-Z][A-Z ]{1,30}$/.test(t)) return `“${t.charAt(0)}${t.slice(1).toLowerCase()}” (a button or short label)`;
  return cutWords(collapseRepeats(t), max);
}

/**
 * Why an item is (or would be) hidden, in plain words for the reveal and highlight-only labels
 * (reviewer, L2): "labelled “Advertisement”", "advert frame", "sponsored links", "looks like an
 * advert". No percentages and no names of layers or models.
 */
export function plainWhy(rule: string | undefined, label?: string): string {
  const word = (label ?? '').replace(/\s+/g, ' ').trim();
  const quoted = word && word.length <= 30 ? `“${cap(word.toLowerCase())}”` : '';
  if (rule === 'L1' || rule === 'L5' || rule === 'L6') return quoted ? `labelled ${quoted}` : 'labelled as an advert';
  if (rule === 'L2' || rule === 'L4') return 'advert frame';
  if (rule === 'L3') return quoted ? `sponsored links (${quoted})` : 'sponsored links';
  return 'looks like an advert';
}
