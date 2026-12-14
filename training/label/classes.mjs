// Round 7: the product's definition of an advert (README "What counts as an advert",
// docs/TRAINING.md), as the judges' verdicts map onto it.
//
// Evaluation (what a miss and a wrong hide are):
//   advert → hide   MUST HIDE: paid placement by a third party (recall; a miss if left)
//   empty  → may    MAY HIDE: empty or unfilled ad slot, or only its "Advertisement" caption
//   house  → may    MAY HIDE: house advert in an ad slot, marked affiliate/deals box, standalone
//                   "Sponsored by" strip on a commercial site
//   part   → stay   MUST STAY as a unit (it holds a paid item among the site's own content)
//   not    → stay   MUST STAY (a wrong hide if hidden)
// Recall is reported twice: on MUST HIDE, and on all hideable ad slots (advert + empty), since
// ad networks often serve nothing to a headless crawler and a slot empty in the crawl is usually
// filled in a real browser.
//
// Training the hide decision: filled against empty does not matter (hiding either is right), so
// advert and empty are both 'hide' (an empty slot may carry its own weight, --empty-weight);
// house stays out of both sets; part/not are 'stay'.
export const EVAL_CLASS = { advert: 'hide', empty: 'may', house: 'may', part: 'stay', not: 'stay' };
export const TRAIN_CLASS = { advert: 'hide', empty: 'hide', house: 'may', part: 'stay', not: 'stay' };
export const CLASS = EVAL_CLASS;
export const VERDICTS = ['advert', 'empty', 'house', 'part', 'not', 'unsure'];
export const classOf = (v) => EVAL_CLASS[v] ?? null;
export const trainClassOf = (v) => TRAIN_CLASS[v] ?? null;
export const hideable = (v) => v === 'advert' || v === 'empty';

/**
 * Two cloud judges' verdicts → a training label, or a dispute for the third vote.
 *   both hideable (advert/empty)          → hide (v 'advert' if either saw a filled advert, else 'empty')
 *   both part/not                         → stay
 *   both house, or house with empty       → may (out of both sets)
 *   house with part/not                   → out (MUST STAY needs both judges; house is out anyway)
 *   hideable with part/not                → disputed
 *   advert with house                     → disputed (paid placement against another MAY HIDE kind)
 *   any 'unsure' or missing class         → disputed (no class to agree on)
 */
export function mergeTrain(a, b) {
  const ca = TRAIN_CLASS[a], cb = TRAIN_CLASS[b];
  if (!ca || !cb) return { disputed: 'unsure' };
  if (ca === 'hide' && cb === 'hide') return { cls: 'hide', v: a === 'advert' || b === 'advert' ? 'advert' : 'empty' };
  if (ca === 'stay' && cb === 'stay') return { cls: 'stay', v: a === b ? a : 'not' };
  if ((a === 'advert' && b === 'house') || (a === 'house' && b === 'advert')) return { disputed: 'paid-vs-house' };
  if ((ca === 'hide' && cb === 'stay') || (ca === 'stay' && cb === 'hide')) return { disputed: 'hide-vs-stay' };
  if (a === 'house' && b === 'house') return { cls: 'may', v: 'house' };
  if ((a === 'house' && b === 'empty') || (a === 'empty' && b === 'house')) return { cls: 'may', v: 'house' };
  return { cls: 'out', v: 'house-vs-stay' };
}

/**
 * Evaluation label from the judges: paid against not paid needs Grok and Luna to agree (as in
 * mergeTrain); filled against empty is decided by the judge that sees the screenshot (Luna;
 * tonight also the local vision vote). Returns {v} or {review: reason} for a look by eye.
 */
export function mergeEval(grok, luna) {
  const m = mergeTrain(grok, luna);
  if (m.disputed) return { review: m.disputed };
  if (m.cls === 'hide') return hideable(luna) ? { v: luna } : { review: 'no-screenshot-verdict' };
  return { v: m.v };
}
