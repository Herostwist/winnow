/**
 * Absolute guards on top of the learned label gate (round 6). Pure functions of the gate's
 * feature vector, so they are unit-tested in Node (tests/unit/gate.test.ts).
 */
import { GATE_NAMES } from './gateNames.ts';

const FIELD_CHECKED = GATE_NAMES.indexOf('pl_fieldChecked');
const FIELD_SAME = GATE_NAMES.indexOf('pl_fieldSame');
const FIELD_WORDS = GATE_NAMES.indexOf('pl_fieldWords');

/**
 * Absolute guard on top of the gate: in the label's place, the item's look-alikes show a field
 * whose value both repeats (other items carry the same word) and varies (others carry other
 * words): a type, category or status field ("Advertisement", "Poster", "Handbill" on a
 * museum's tiles), not a disclosure. A native ad in a story grid carries its label where the
 * stories carry a kicker, but no story carries the same word (round 6: 0 of 1,017
 * teacher-confirmed units match this, 213 negatives do).
 */
export function fieldValue(x: readonly number[], distinct: number): boolean {
  // At least two other values: "Ad" on some cards and "You may also like" on the rest
  // (Autotrader) are two kinds of promotion, not a field.
  return distinct >= 2 && (x[FIELD_CHECKED] ?? 0) >= 1 && (x[FIELD_SAME] ?? 0) >= 0.2 && (x[FIELD_WORDS] ?? 0) >= 0.2;
}

const IN_HEADING = GATE_NAMES.indexOf('g_inHeading');

/**
 * Absolute guard: the label is (in) the item's heading while the look-alike items have other
 * words there: the item's title is the word ("Promoted", a film; "Sponsored", a song), not a
 * disclosure. Round 6 data: 2 teacher-confirmed units match (an advertorial kicker set as a
 * heading), 24 negatives do.
 */
export function titleWord(x: readonly number[]): boolean {
  return (x[IN_HEADING] ?? 0) >= 1 && (x[FIELD_CHECKED] ?? 0) >= 1 && (x[FIELD_WORDS] ?? 0) >= 0.5;
}

/** Pages whose language uses "ad" as an ordinary word (Turkish: name; Hungarian: gives; Latin). */
const AD_NATIVE = new Set(['tr', 'hu', 'az', 'la', 'sq']);

/** Absolute guard: a bare "ad"/"ads" on a page in a language where "ad" is an ordinary word. */
export function nativeWord(word: string, pageLang: string): boolean {
  return /^ads?$/i.test(word.trim()) && AD_NATIVE.has(pageLang.toLowerCase().split(/[-_]/)[0] ?? '');
}

/** Words that also mean "announcement" or "notice" (Arabic, French classifieds). */
const POLYSEMOUS = new Set(['إعلان', 'اعلان', 'annonce', 'annonces']);
const AD_SIZE = GATE_NAMES.indexOf('u_adSize');
const IFRAME = GATE_NAMES.indexOf('pl_iframe');
const EMPTY_SLOT = GATE_NAMES.indexOf('pl_emptySlot');

/**
 * Absolute guard: a word that equally means "announcement" counts as a disclosure only on an
 * ad-shaped box, a frame or an empty slot (round 6 data: 0 of 2,167 teacher-confirmed units
 * outside those; university notice lists and classifieds are the negatives).
 */
export function polysemousNotSlot(word: string, x: readonly number[]): boolean {
  return POLYSEMOUS.has(word.trim().toLowerCase()) && !x[AD_SIZE] && !x[IFRAME] && !x[EMPTY_SLOT];
}

const OFF_HOSTS = GATE_NAMES.indexOf('u_offHosts');
const FRAME_OFF = GATE_NAMES.indexOf('u_frameOff');
const LINK_TRACK = GATE_NAMES.indexOf('g_linkTrack');

/**
 * Absolute guard (round 7): "Promoted" on its own is also a league promotion, a forum rank, a
 * campaign's status in the advertiser's own dashboard and a job board's boost. It counts as a
 * disclosure only with evidence of a third party: a link to another site, a tracking link, an
 * ad-shaped box or a frame. (Round 7 cloud labels, the bare word on a unit with none of these:
 * 19 not adverts against 12 adverts, all on two sites; with one of them: 10 adverts, 5 not.)
 */
export function bareWordNoEvidence(word: string, x: readonly number[]): boolean {
  return word.trim().toLowerCase() === 'promoted' && !(x[OFF_HOSTS] > 0) && !(x[FRAME_OFF] > 0) && !(x[LINK_TRACK] > 0) && !(x[AD_SIZE] > 0) && !(x[IFRAME] > 0);
}

const SAME_WORD = GATE_NAMES.indexOf('g_sameWordOnPage');
/** Badges that also mark classified listings, forum ranks and notices: many of them on a page is a caution. */
const AMBIGUOUS = /^(?:ads?|adverts?|promoted|pr|annonces?|إعلان|اعلان)$/i;
const PEERS = GATE_NAMES.indexOf('pl_peers');
const PEERS_WITH_WORD = GATE_NAMES.indexOf('pl_peersWithWord');
/** Counts above these say nothing more about a unit that stands on its own merits. */
export const SAME_WORD_CAP = 8;
export const PEERS_CAP = 3;

/**
 * Round 9 (F9): the gate learned that a word on very many look-alike items is often the site's
 * own field ("Ad" on classified listings), and its score sank under the cut for the seventeenth
 * "Advertisement" where the ninth had passed, by a hair. A unit that carries an unambiguous
 * disclosure of its own and leads to another site is judged on its own merits: how many others
 * carry the same label, on the page or beside it, stops counting at a few. Ambiguous badges, and
 * units that only link to the site itself, keep the caution; so does a unit most of whose
 * neighbours do not carry the word. Nothing else about the unit is changed.
 */
export function ownMerits(word: string, x: readonly number[]): readonly number[] {
  if (AMBIGUOUS.test(word.trim()) || !((x[OFF_HOSTS] ?? 0) > 0 || (x[FRAME_OFF] ?? 0) > 0)) return x;
  const y = [...x];
  y[SAME_WORD] = Math.min(SAME_WORD_CAP, x[SAME_WORD] ?? 0);
  if ((x[PEERS_WITH_WORD] ?? 0) >= 0.5) y[PEERS] = Math.min(PEERS_CAP, x[PEERS] ?? 0);
  return y;
}
