// Structural ad evidence for a region WITHOUT a strong disclosure label (round 5).
//
// Without a label the built-in model must be near certain (adAtNoLabel, 0.998) before a region
// is hidden. Regions that also carry evidence a person would read as "this is an ad slot" may be
// hidden at a lower probability, EVIDENCE_AT:
//   - the region, its parent, its frame or its first child is named like an ad slot (class, id,
//     aria-label or data-* tokens such as "ad", "advert", "mpu", "leaderboard"; dom.ts
//     AD_NAME_TOKENS, a short hand-written list, nothing from a filter list), or
//   - it carries a weak label that is an ad word on its own ("Advertising", "Werbung", "Reklama",
//     "Annonce": weak because the same words are ordinary nouns elsewhere).
// A provider credit ("Powered by", "Presented by", "In partnership with") never counts: it
// credits a recommendation widget as often as an ad (a news site's own "similar articles,
// powered by …" box). A frame's size or origin alone never counts (N2: an untitled frame is not
// hidden on its shape).
//
// EVIDENCE_AT was chosen on the development split with out-of-fold scores (no wrong hide on
// unlabelled dev rows at 0.985; the first one appears at 0.97) and then confirmed once on the
// held-out test split: unlabelled recall 0.232 → 0.348, wrong hides 0 → 0.
import type { CandidateDescriptor } from './types.ts';

export const EVIDENCE_AT = 0.985;

const AD_WORD =
  /^(?:ads?|adverts?|advertising|advertisements?|werbung|reklam[ae]?|annon(?:s|se|ce|ces)|anuncios?|annunci|annuncio|mainos|publicidad|pubblicità|publicité|publicidade|reclame|advertentie)$/i;
const CREDIT = /^(?:powered|presented|brought|in partnership)\b/i;

export function adEvidence(d: CandidateDescriptor): boolean {
  const l = d.label;
  if (l && CREDIT.test(l.text)) return false;
  if (d.facts?.adName) return true;
  return !!l && AD_WORD.test(l.text.trim());
}
