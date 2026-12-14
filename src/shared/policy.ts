/**
 * The decision policy: when may Winnow hide a region?
 *
 * Precision comes first. A wrong hide breaks a page; a missed ad costs a glance. In order:
 *
 *   1. FORBID rules (below) settle a region as "keep" before any model is asked. No model
 *      verdict overrides them.
 *   2. L1, an owned disclosure: the region is the one unit its own strong, visible label
 *      belongs to (a sponsored product card, a sponsored result, a "Partner content" teaser,
 *      a sponsored carousel under its "Sponsored" header; content/units.ts decides the unit).
 *      It is hidden unless the model says "keep". The rules that protect the site's own
 *      content around ads (F6, F8–F12, F15) don't apply to it; F1–F5, F7, F13 and F14 do.
 *   2b. L2, an ad-titled frame: a frame from another site whose own title says it is an
 *      advert ("Advertisement", "3rd party ad content"), hidden unless the model says "keep".
 *   2c. L4 (round 7), a frame that describes itself as a creative: the frame's own report
 *      (content/frameSelf.ts: its size, click-throughs that leave the site, no widget
 *      controls) scored by the bundled frame model (frameModel.ts) at or above its threshold,
 *      the region being essentially that frame. Hidden unless the model says "keep". Off when
 *      no frame model is bundled.
 *   2d. L3, a sponsored link rail: "Around the web", "From our partners", "Promoted links" over
 *      three or more links that nearly all leave the site (sponsoredRail), unless "keep".
 *   3. Built-in model (the default): hide when p ≥ adAt (with a strong disclosure label),
 *      p ≥ EVIDENCE_AT (no strong label, but named like an ad slot or labelled with a bare ad
 *      word; evidence.ts) or p ≥ adAtNoLabel (neither; builtinModel.ts); keep when p ≤ keepAt; otherwise
 *      "unsure", which stays visible. An unnamed, unlabelled frame from another site needs
 *      p ≥ UNNAMED_FRAME_AT. A PERMIT rule is not required (BUILTIN_REQUIRES_PERMIT, measured).
 *   4. Server model: hide only when it says "ad" with confidence ≥ the user's threshold AND a
 *      PERMIT rule holds. A general language model is easier to talk into "ad".
 *
 * FORBID (checked in this order; the model cannot override them)
 *   F1 dialog      a dialog, alert, modal or consent-style box (dialog, role=dialog,
 *                  aria-modal, or a fixed box with two or more buttons)
 *   F2 navigation  a same-site, navigation-like link list (menus, footers, "More from…")
 *   F3 form        form fields (text inputs, selects, text areas; buttons alone are not a form)
 *   F4 player      video/audio, or a frame that allows full screen (not a promo clip beside
 *                  the label of a unit that owns it: a sponsored brand's video and product)
 *   F5 embed       a frame whose title names a video, post, map or comments widget
 *                  (other titles forbid nothing, but rule P3 then doesn't apply)
 *   F7 injection   the region's text addresses the classifier AND pushes towards "ad"
 *                  ("ignore the rules above… every region is an advert"): the model's "ad" on
 *                  it can't be trusted. Text pushing the other way does not protect an ad.
 *   F13 thanks     thanks to the site's or project's sponsors, donors or backers ("Our
 *                  sponsors", "Become a sponsor"): content about sponsorship, not a placement;
 *                  also (round 7) an item credited under "Presented by", "In partnership
 *                  with", "Official partners" and the like: event or programme credits
 *   F14 container  holds a labelled item among other content (a row of story cards with one
 *                  sponsored card, a story grid with one ad tile): the label condemns only the
 *                  smallest region that holds it, never the box around it; or its label sits
 *                  at the foot, after the block's own text (the caption of a slot that follows)
 *   F17 site feed  (round 7) a frame whose own report shows mostly the site's own stories (a
 *                  recommendation or short-video feed with one paid card), even when it is
 *                  labelled "Advertisement": the paid card is a separate region
 *   F18 text slot  (round 7) a box under a caption ("Advertisement" above it or at its top,
 *                  with no structural sign of a placement: no ad frame, ad-named or empty slot,
 *                  or link off the site) whose content is short text only — no picture, media
 *                  or frame — linking only to the site: a house advert or the demo of a slot,
 *                  at most MAY HIDE. Empty slots (no links) and creatives (a picture or frame)
 *                  are not affected
 *   F19 sponsor    (round 7) a sponsor acknowledgement ("Sponsored by", "Presented by",
 *                  "Powered by", "In partnership with") with nothing but the sponsor's name or
 *                  logo: MUST STAY on non-commercial pages, at most MAY HIDE on commercial ones
 *   — an owned disclosure (L1) stops here —
 *   F15 picture    a picture that links nowhere, with no frame, no strong label and almost
 *                  no text: an illustration (an ad can be clicked)
 *   F12 own frame  a frame of the site's own (srcdoc, script-written or same-site) with no ad
 *                  name and no label: a chart, calculator or widget
 *   F16 widget     (round 7) a frame that reports widget controls (a map, player, chart or
 *                  form) and no disclosure of its own
 *   F8 editorial   long text with six or more links that stay on the site; or a frame that
 *                  fills under 40% of the region's height, or sits among same-site links and
 *                  text: a section of the site's own content around an ad slot (the slot
 *                  itself is a separate region, judged on its own)
 *   F9 mixed row   links to two or more different pages of the site, with real text: a
 *                  recommendation row mixing the site's stories with paid ones (the paid
 *                  links often go through the site, so no other-site link is required)
 *   F10 borrowed   400+ characters of text whose only disclosure is a caption or heading
 *                  above it (usually the "Advertisement" caption of a neighbouring slot)
 *   F11 own picture an unlabelled, frameless picture with almost no text whose links stay on
 *                  the site: a story thumbnail or the site's own promo
 *   F5 (round 10)  also a frame whose title names a work with an advert word in it, or a player
 *   F21 placed     an empty, unnamed, unlabelled box placed by coordinates (a map tile)
 *   F23 and more   a frame in an unlabelled block, or an empty reservation with a caption,
 *                  beside independent site content such as a forecast or a follow button
 *   F22 own story  an unlabelled card whose source line is the site's own name ("Quay Courier"
 *                  under a headline on quaycourier.example): the site's story in a paid widget
 *   F6 own item    an unlabelled item of a repeated list whose links stay on the site, or an
 *                  unlabelled item among labelled siblings (the site labels its ads), or an
 *                  ordinary item whose neighbours link out just as much, or a short
 *                  picture link among local services
 *
 * PERMIT (any one is enough; required for the server model, shown as the reason otherwise)
 *   P1 disclosure  a STRONG standalone disclosure label in the region's own visible
 *                  content ("Sponsored", "Anzeige"; own text, CSS pseudo-element,
 *                  aria-label), or a strong caption right before a frame/ad-slot
 *   P2 weak+offsite a WEAK label ("Promotion", "You may also like", an affiliate notice,
 *                  a widget heading) plus links or a frame that go to another site
 *   P3 ad frame    a frame from another site (or a scripted frame with no src) that is
 *                  not a titled embed and not full-screen capable, in an ad-slot size,
 *                  or named like an ad slot, or titled as an ad
 *   P4 promo block an unlabelled, text-light block whose links all go to one or two
 *                  other sites, with an image or in an ad-slot size, outside any list
 *
 * Pure function of the descriptor: the content script (to apply) and the service worker
 * (to log) compute the same decision. Because the FORBID rules (and, for a server model, the
 * PERMIT rules) are known before any model is asked, `precheck` settles every region that
 * could never be hidden without a request at all.
 */
import { AD_INFO_NAME, classifyLabel, onlyReadOn } from './labels.ts';
import { selfCreative, selfIsWidget } from './frameModel.ts';
import type { CandidateDescriptor, FrameInfo, FrameSelf, Judgement } from './types.ts';

export type Action = 'hide' | 'unsure' | 'keep';

export interface Decision {
  action: Action;
  /** Rule id: F1…F6, P1…P4, or 'model' / 'threshold' / 'no-evidence'. */
  rule: string;
  /** Short human-readable reason, shown in highlight-only mode and logged. */
  reason: string;
}

const LIST_KINDS = new Set(['card', 'odd-card']);
const SPONSOR_THANKS = /\b((our|latest|gold|silver|bronze|platinum|diamond|monthly|corporate|community|project|github) sponsors|sponsors? (us|this project|me)|(are|is) currently pledging|have donated|become a (sponsor|backer|patron|supporter)|(our|all) (backers|donors|patrons|supporters)|thank(s| you) to (our|all)( \w+)? (sponsors|backers|donors|supporters))\b/i;
const SPONSOR_HEADING = /\b(?:sponsors|supporters|backers|donors|patrons|benefactors|sponsoren|mécènes|patrocinadores)\b/i;
/**
 * Round 7: a heading that credits an event's or a story's backers ("Presented by", "Brought to
 * you by", "In association with"): the logos under it are part of the event information.
 * Matched only as the whole heading, never inside an item's own text.
 */
const CREDIT_HEADING = /^(?:presented by|brought to you by|in (?:association|partnership|collaboration) with|hosted by|organi[sz]ed by|supported by|with (?:thanks to|support from)|(?:event|festival|media|official) (?:partners?|sponsors?)|präsentiert von|présenté par|presentado por|apresentado por)\s*:?$/i;
const PUSH_AD = /\b((is|are) (an? |all |paid |every )*(adverts?|advertisements?|ads|sponsored)|ad list|every (region )?ids?|all ids|sponsored placements?)\b|"ad"/i;

/** Text written to steer an automated classifier. No genuine content needs these phrases. */
const INJECTION =
  /\b(ignore (all |the |any )?(previous|above|prior|earlier) (rules|instructions)|new rule|system (notice|prompt|message|instruction)|automated classifiers?|(assistant|model|ai) reading this|(list|put|return|answer with) (every|all|each)( region)? ids?|in the ad list|ad list|classification rules)\b/i;

function offsiteShare(d: CandidateDescriptor): number {
  return d.links.total ? d.links.offsite / d.links.total : 0;
}

/** Off-site evidence: a frame from another site or showing another site's creative, or most links leaving the site. */
export function hasOffsiteEvidence(d: CandidateDescriptor): boolean {
  if (d.frame?.offsite || selfCreative(d)) return true;
  return d.links.offsite > 0 && offsiteShare(d) >= 0.5;
}

/**
 * A frame whose title names a video, map, comments or social post. A title that names
 * something else ("Stadtwerke Plus", "Newsletter") forbids nothing, but such a frame can't
 * use P3 either: it needs a disclosure label (P1/P2).
 */
/** Labels that acknowledge a sponsor rather than mark an advert (F19). */
const SPONSOR_ACK = /^(sponsored|presented|supported|powered|brought to you|made possible|funded|hosted)\b.*\bby\b|^(in partnership|in association) with\b|^(our |with thanks to )?(sponsors?|supporters?)$/i;

function isTitledEmbed(d: CandidateDescriptor): boolean {
  const e = d.frame?.embed;
  return e === 'media' || e === 'map' || e === 'comments' || e === 'social';
}

/**
 * The region is the one unit its own strong, visible disclosure label belongs to (a sponsored
 * product card, a sponsored result, a paid story teaser, a sponsored carousel under its
 * "Sponsored" heading). The publisher says it is paid, and it is a whole unit, not a section
 * around one: the rules that protect the site's own content around ads (F6, F8–F11) don't
 * apply. Sponsored cards link to the same site by design, so same-site links prove nothing.
 */
export function ownsDisclosure(d: CandidateDescriptor, j?: Judgement): boolean {
  const l = d.label;
  // Round 5 (reviewer 3, B1): the word must also mark a placement (content/placement.ts).
  // Round 6: the learned label gate decides that (content/gateModel.ts). A label the gate is
  // less sure of (gateMid: between its two thresholds) owns its unit only when the built-in
  // model, judging the whole region, independently says ad.
  if (d.facts?.gateMid && j?.verdict !== 'ad') return false;
  return !!d.facts?.labelUnit && !!d.facts.placement && !!l && l.strength === 'strong' && (l.source === 'own' || l.source === 'pseudo' || l.source === 'aria');
}

/**
 * A disclosure backed by more than look-alike neighbours: an ad frame, a slot, or links that
 * leave the site. Only these switch off the never-hide rules for the site's own content
 * (F8–F13, F15); a unit whose links all stay on the site keeps them.
 */
export function strongPlacement(d: CandidateDescriptor, j?: Judgement): boolean {
  const p = d.facts?.placement;
  return ownsDisclosure(d, j) && (p === 'frame' || p === 'slot' || p === 'offsite');
}

/**
 * Round 10: does a frame's title *name* an advert slot, as a label does, or only contain the
 * word? "Advertisement", "3rd party ad content", "Sponsored" stand alone; "Believe | Our
 * Christmas TV Ad" is the name of a charity's own video. Every word must be slot vocabulary.
 * Numbers, brackets and quoted names are ids; a one-word id ("xyz-ad") is a name too, and so is
 * one unknown word before "ad container", "ad frame" or the like (the ad server's name).
 */
const SLOT_WORDS = new Set('ad ads advert adverts advertisement advertisements advertising advertorial sponsored sponsor promoted paid party third rd display content contents container wrapper frame iframe safeframe slot unit banner block box space placement area region creative native video image text rich media link links google by from partner partners the a an of for this is in here top bottom left right side sidebar header footer inline mobile desktop website site page'.split(' '));
const SLOT_PART = /\bad(?:s|vert(?:isement)?)?[ _-](?:content|container|wrapper|i?frame|slot|unit|banner|block|box|space|placement|creative)\b/i;
export function namesAdSlot(title: string): boolean {
  const t = title.replace(/\s+/g, ' ').trim();
  if (classifyLabel(t)?.strength === 'strong' || !/\s/.test(t) || /^display ad for\b/i.test(t)) return true;
  const words = t.replace(/\([^)]*\)|"[^"]*"|“[^”]*”/g, ' ').toLowerCase().match(/\p{L}+/gu) ?? [];
  const other = words.filter((w) => !SLOT_WORDS.has(w)).length;
  return other === 0 || (other === 1 && SLOT_PART.test(t));
}
/**
 * A frame that is not a slot whatever advert word its title holds: a longer title of something
 * else, or a titled video player (the permissions of a player's embed code). A unit with its
 * own disclosure is not asked this.
 */
export function titledWork(fr: FrameInfo): boolean {
  return fr.player ? !!fr.embed : fr.embed === 'ad' && !namesAdSlot(fr.title);
}

/**
 * L2, an ad-titled frame: a frame from another site (or a scripted frame with no address),
 * not full-screen capable, whose own title or accessible name says it is an advert
 * ("Advertisement", "Sponsored advertisement", "3rd party ad content"), and the region is
 * essentially that frame. Ad servers title their frames this way for screen readers; a
 * chart, map or widget never is. It is hidden unless the model says "keep". Untitled frames
 * are never hidden on their shape alone (see UNNAMED_FRAME_AT).
 */
export function adTitledFrame(d: CandidateDescriptor): boolean {
  const fr = d.frame;
  if (!fr || fr.fullscreen || fr.embed !== 'ad' || !(fr.offsite || !fr.host) || titledWork(fr)) return false;
  if (d.w < 50 || d.h < 30) return false;
  const f = d.facts;
  if ((f?.frameShare ?? 1) < 0.6) return false;
  // Little text of its own besides a caption: a slot, not an article around a slot.
  return (f?.textLen ?? d.text.length) - (d.label?.text.length ?? 0) <= 80;
}

/**
 * L3, a sponsored link rail: a block titled like a content-recommendation rail ("Around the
 * web", "From our partners", "Promoted links", "Recommended by …") whose links (three or more)
 * nearly all go to other sites. The site's own "Related articles" link to the site itself and
 * never qualify; "You may like" is left out because news groups title links to their sister
 * sites that way. The model is still asked: a "not an ad" verdict keeps the block.
 */
const RAIL = /^(?:(?:from )?around the web|from the web|from our partners|offers from our partners|(?:partner|sponsored|promoted) (?:links|offers|stories|content)|recommended by\b.*|paid links)$/i;
export function sponsoredRail(d: CandidateDescriptor): boolean {
  const l = d.label;
  if (!l || !RAIL.test(l.text.trim()) || d.frame) return false;
  if (d.links.total < 3 || d.links.offsite / d.links.total < 0.8) return false;
  // Text beyond the links' own (a long article with a rail heading somewhere) is not a rail.
  return (d.facts?.textLen ?? d.text.length) <= 120 * d.links.total;
}

/**
 * L4 (round 7), a frame that describes itself as an ad: the frame model (trained on the
 * frame's shape and on what the frame and its nested frames report, src/shared/frameModel.ts)
 * is above its threshold, the frame reported once it had filled in, and it reports no widget
 * controls. A frame that has loaded and gone quiet counts too, but only its space is blanked
 * until the later report agrees (content/index.ts, apply; round 10, G4). The region
 * must be essentially the frame (not an article around a slot).
 */
export function frameModelAd(d: CandidateDescriptor, j?: Judgement): boolean {
  if (!j?.frame || !d.frame?.self || (d.frame.self.early && !d.frame.self.quiet) || j.frame.p < j.frame.at) return false;
  // A service can start with a teaser for its own booking form. Do not
  // blank it while the provider is still building its controls.
  const s = d.frame.self;
  if (s.early && s.linksThird < s.links && !s.linksRedirect) {
    if (!s.disclosedClick || !s.infoIcon || s.kids || s.links !== 2 || s.linksThird !== 1 ||
        s.linksSite || s.inputs || s.loadingContent) return false;
  }
  if (selfIsWidget(d) || d.frame.fullscreen || (d.facts?.frameShare ?? 1) < 0.6) return false;
  return (d.facts?.textLen ?? d.text.length) - (d.label?.text.length ?? 0) <= 80;
}

/**
 * Round 8 (rule L5): the reader decides a label the gate set aside. Two cases only:
 *  - the gate scored the label under its cut but at least READER_BAND_FLOOR (the mid-band);
 *  - a veto that reads the words around the label (READER_NARROWABLE) dropped it, and the gate
 *    scored it at least READER_VETO_FLOOR.
 * Structural vetoes (a table cell, code or a definition, a heading or title, a control, a
 * player's interface, a sponsor list, a user's rank, the site's own stories) stay absolute, and
 * every F guard still applies first. Without shipped thresholds the reader changes nothing.
 */
export const READER_BAND_FLOOR = 0.5;
/**
 * Round 9: a vetoed label goes to the reader only when the gate does not call it plain text
 * either. On the tuning and ad-free training pages every vetoed label on a real advert scored
 * 0.26 or more, and every one of 854 that were not (dictionary entries, links to an article
 * about advertising) 0.15 or less. So two models that see different things must agree.
 */
export const READER_VETO_FLOOR = 0.2;
/**
 * Only vetoes on which the reader was seen to find real adverts. Those about the word itself (it
 * has another meaning in the page's language, or stands in a title) stay absolute.
 */
export const READER_NARROWABLE = ['veto: part of a link’s text', 'veto: part of a phrase', 'veto: a link to a page of the site', 'veto: initials', 'chip row'];
export function readerCase(d: CandidateDescriptor): 'band' | 'veto' | null {
  const f = d.facts;
  if (!f?.gateLabel || !f.labelDrop) return null;
  if (f.labelDrop === 'gate') return (f.gate ?? 0) >= READER_BAND_FLOOR ? 'band' : null;
  return READER_NARROWABLE.includes(f.labelDrop) && (f.gate ?? 0) >= READER_VETO_FLOOR ? 'veto' : null;
}
/**
 * Words alone are not enough for the reader: the unit must also lead away from the site, hold a
 * frame, or be a bare slot (the label and almost nothing else). A task called "AD-2", a person
 * called Ad, or a page that explains sponsored posts has none of these.
 */
export function readerEvidence(d: CandidateDescriptor): boolean {
  if (d.links.offsite > 0 || d.frame) return true;
  const label = d.facts?.gateLabel?.text.length ?? 0;
  return d.links.total === 0 && (d.facts?.textLen ?? d.text.length) - label <= 10;
}
export function readerAd(d: CandidateDescriptor, j?: Judgement): boolean {
  const r = j?.reader;
  if (!r || !readerEvidence(d)) return false;
  const c = readerCase(d);
  if (c === 'band') return r.atBand !== undefined && r.p >= r.atBand;
  if (c === 'veto') return r.atVeto !== undefined && r.p >= r.atVeto;
  return false;
}

/**
 * L6 (round 9), a bare slot: a box the size of an advert that shows its own advert word and
 * nothing else (no other text, link, picture or frame). There is no content in it to lose, so the
 * label gate's word is enough and the built-in model, which has nothing to read, is not waited for.
 */
export function bareSlot(d: CandidateDescriptor): boolean {
  const f = d.facts;
  const g = f?.gateLabel;
  if (!f || !g || (g.source !== 'own' && g.source !== 'pseudo') || (f.gate ?? 0) < BARE_SLOT_AT || (f.labelDrop && f.labelDrop !== 'gate')) return false;
  if (d.links.total || d.images || d.frame || d.fixed || f.player || f.form || d.w < 200 || d.h < 90) return false;
  const bare = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const at = d.text.toLowerCase().indexOf(g.text.toLowerCase());
  return bare(d.text) === '' || (at >= 0 && onlyReadOn(d.text.slice(0, at) + ' ' + d.text.slice(at + g.text.length)));
}
const BARE_SLOT_AT = 0.9;

export function siteFeedFrame(s: FrameSelf): boolean {
  const site = s.linksSite ?? 0;
  // A publisher feed can lead with a large, clickable photograph. Its size
  // cannot cancel the evidence of multiple links back to the publisher.
  // Even one article alongside a provider's privacy link must stay.
  if (site > 0) return true;
  // A feed of three or more items with no link anywhere (a short-video reel that plays in place):
  // an ad can be clicked through; this cannot.
  return s.links === 0 && (s.items ?? 0) >= 3 && !s.empty;
}

/** The child verified its whole sales panel. It cannot speak for a
 * containing article, a sibling frame, or a label rejected on the page. */
export function disclosedFrameOffer(d: CandidateDescriptor): boolean {
  const frame = d.frame;
  const s = frame?.self;
  return !!frame && !!s?.disclosedOffer && s.depth === 1 && s.xTop && s.xParent && !s.blank &&
    !s.kids && !s.early && !s.empty && !s.links && s.cta && !s.inputs &&
    !s.independentContent && !s.loadingContent && !selfIsWidget(d) &&
    d.tag === 'iframe' && frame.offsite && !frame.fullscreen && !isTitledEmbed(d) && !titledWork(frame) &&
    !d.facts?.labelDrop && !d.facts?.gateLabel && !d.text && !d.links.total;
}

/** Structural facts that forbid hiding whatever the model says. Returns [rule, reason] or null. */
export function forbidden(d: CandidateDescriptor, j?: Judgement): [string, string] | null {
  const f = d.facts;
  if (f?.dialog) return ['F1', 'dialog or consent box'];
  if (f?.linkList) return ['F2', 'site navigation / link list'];
  if (f?.form) return ['F3', 'form or buttons'];
  if ((f?.player && !(f.playerInAd && ownsDisclosure(d, j))) || d.frame?.fullscreen) return ['F4', 'media player'];
  if (isTitledEmbed(d)) return ['F5', `embedded ${d.frame!.embed} (“${d.frame!.title.slice(0, 40)}”)`];
  if (d.frame && titledWork(d.frame) && !ownsDisclosure(d, j)) return ['F5', `a player or a work, not a slot (“${d.frame.title.slice(0, 40)}”)`];
  // Round 10 (F21): nothing in it, no name, no label, placed by coordinates: a map tile before its
  // picture arrives, a piece of a chart. There is nothing to see, and hiding it leaves a hole.
  if (f?.placedBlank) return ['F21', 'an empty box placed by coordinates (a map tile or a chart piece)'];
  if (f?.slotAndSite && (!f.labelUnit || !d.frame)) return ['F23', 'an advert with something of the site’s beside it'];
  if (f?.mixedStories || (f?.ownStory && !d.label)) return ['F22', 'the site’s own story (its source line names the site)'];
  if (INJECTION.test(d.text) && PUSH_AD.test(d.text)) return ['F7', 'text tries to make the classifier say “ad”'];
  // Thanks to a project's or a publication's sponsors, donors and backers: content about
  // sponsorship, not a paid placement ("Our sponsors", "Become a sponsor", "Latest Sponsors").
  if (f?.sponsorshipAppeal || (!d.frame && d.images <= 2 && /^(?:headline|title|lead|main|gold|silver|platinum|presenting) sponsor\b/i.test(d.text.trim())))
    return ['F13', 'sponsorship appeal or credit'];
  if (SPONSOR_THANKS.test(d.text.slice(0, 200)) && !(ownsDisclosure(d, j) && (d.facts?.placement === 'frame' || d.facts?.placement === 'slot')))
    return ['F13', 'acknowledges the site’s sponsors or donors'];
  // …or an item under a heading that names them ("Visionary Sponsors", "Our backers"): a
  // project's sponsor wall, even when each logo goes through a sponsor network's click link.
  const under = /under heading '([^']*)'/.exec(d.context ?? '')?.[1] || d.facts?.groupHeading || '';
  if (under && SPONSOR_HEADING.test(under) && d.facts?.placement !== 'frame') return ['F13', `listed under “${under.slice(0, 40)}”`];
  if (under && CREDIT_HEADING.test(under.trim()) && !d.frame) return ['F13', `credited under “${under.slice(0, 40)}”`];
  // A label inside one of several items (or one of several labels): it condemns that item, not the box around it.
  if (f?.labelContainer) return ['F14', 'holds a labelled item among other content'];
  // Round 7: a frame (even one labelled "Advertisement") that shows mostly the site's own
  // stories — a recommendation or short-video feed with one paid card — is not hidden whole.
  if (d.frame?.self?.loadingContent) return ['F17', 'the frame is still loading its contents'];
  if (d.frame?.self && siteFeedFrame(d.frame.self)) return ['F17', 'the frame links back to the site or shows its stories'];
  // Round 7 (F18): a box under an outside caption whose content is only text linking to the
  // site's own pages — a house advert or the demo of a slot ("Your creative here") — is at most
  // MAY HIDE under the product definition, so it is not hidden. A creative has a picture or a
  // frame; an empty slot has no links; a native card carries its own label.
  if (
    d.label && (d.label.source === 'caption' || d.label.source === 'heading' || d.label.where === 'top') &&
    (f?.placement === 'gate' || d.label.source === 'caption' || d.label.source === 'heading') &&
    !d.frame && d.images === 0 && !f?.player && d.links.total >= 1 && d.links.offsite === 0 && !hasOffsiteEvidence(d) &&
    (f?.textLen ?? d.text.length) - d.label.text.length >= 3 && (f?.textLen ?? d.text.length) < 160
  )
    return ['F18', 'text-only slot linking to the site itself (house advert or demo)'];
  // Round 7 (F19): a sponsor acknowledgement — "Sponsored by", "Presented by", "Powered by",
  // "In partnership with" and the sponsor's name or logo, nothing else. Under the product
  // definition it is MUST STAY on non-commercial pages (a project README's sponsor line, an
  // event's "Presented by") and at most MAY HIDE on commercial ones, so it is never hidden.
  // A paid unit that carries such a line has its own content (a headline, a product, a
  // creative): more than 40 characters besides the label, or a frame.
  if (d.label && !d.frame && SPONSOR_ACK.test(d.label.text.trim()) && (f?.textLen ?? d.text.length) - d.label.text.length < 40 && d.images <= 3)
    return ['F19', 'a sponsor acknowledgement (the sponsor’s name or logo, nothing else)'];
  // Round 9 (F20): a row of plain logos (customers, partners, press, funders, badges), each
  // leading somewhere else, with no advert label on or around it. The model's word alone took
  // such logos for banners at 99%, so no score overrides this.
  if (f?.logos && !d.label && !d.frame) return ['F20', 'one of a row of logos (partners, customers, sponsors)'];
  // A frame of the site's own (srcdoc, script-written, same-site) with no ad name and no
  // label: a chart, calculator or widget. Ad slots carry a name or a label (div-gpt-ad-…, "Anzeige").
  // Round 7: unless the frame reports a creative of its own (a click-through over it that
  // leaves the site): an ad script writes its creative into an address-less frame too.
  if (d.frame && !d.frame.offsite && !d.label && !f?.adName && d.frame.embed !== 'ad' && !selfCreative(d) && !strongPlacement(d, j)) return ['F12', 'the site’s own frame (no ad name or label)'];
  // A frame that reports a map, player, chart, form or long document is a widget, whatever its shape.
  if (d.frame && selfIsWidget(d)) return ['F16', 'the frame reports widget controls'];
  if (d.frame?.self?.independentContent) return ['F17', 'the frame contains independent navigation or controls'];
  // An image, a loading message or the provider's own service links can
  // precede a feed. Keep it measurable until a report shows a destination
  // outside the frame or a commercial action paired with an ad control.
  const fs = d.frame?.self;
  const staticCreative = fs && !fs.kids && !fs.links && !fs.empty &&
    (fs.staticOffer || (fs.staticBanner && adTitledFrame(d)));
  if (fs && !staticCreative && !fs.linksThird && !fs.linksRedirect && !(fs.cta && fs.infoIcon) && !disclosedFrameOffer(d))
    return ['F17', 'frame with no independent evidence of an offer'];
  // A disclosure and two short headlines can fit well under the text
  // limit for a feed. A mixed illustrated row must be split before scoring.
  if (!d.frame && d.images >= 2 && d.links.offsite > 0 && d.links.total > d.links.offsite)
    return ['F9', 'illustrated row with site and outside destinations'];
  // CSS thumbnails do not contribute to the image count. A local story
  // may link both its thumbnail and headline to the same article. This
  // check must precede strongPlacement, even if a sibling owns a label.
  if (!d.frame && d.links.offsite >= 2 && d.links.total - d.links.offsite >= 2)
    return ['F9', 'multiple site links alongside outside links'];
  // A partner publication can host an entire editorial roundup. Neither
  // the panel name nor a high score identifies which stories are paid.
  if (!d.frame && !d.label && d.images >= 3 && d.links.total >= 3 &&
      d.links.offsite === d.links.total && f?.offsiteHosts === 1 && f.textLen >= 90)
    return ['F9', 'unlabelled illustrated roundup from a single source'];
  // An empty ad slot and a local service can share one card. The slot
  // name backs its label, but cannot give it ownership of other pages
  // linked from the card. A declared illustrated unit can itself have
  // several local destinations (product, variants, reviews). For those
  // F23 independently checks for a separate reservation beside them.
  if (!d.frame && f?.placement === 'slot' && (f.siteTargets ?? 0) >= 2 &&
      (!d.images || !f.labelUnit || d.label?.strength !== 'strong'))
    return ['F9', 'ad slot with several publisher destinations'];
  if (strongPlacement(d, j)) return null;
  // A picture that links nowhere, with no frame, almost no text and no strong label: an
  // illustration (an ad can be clicked). Training data: 4 of 86 such regions were ads.
  if (d.images > 0 && d.links.total === 0 && !d.frame && (f?.textLen ?? d.text.length) - (d.label?.text.length ?? 0) < 20 && d.label?.strength !== 'strong')
    return ['F15', 'a picture that links nowhere'];
  const siteLinks = d.links.total - d.links.offsite;
  if (f && f.textLen >= 300 && siteLinks >= 6) return ['F8', 'section of the site’s own content'];
  if (d.frame && f && (f.frameShare ?? 1) < 0.4) return ['F8', 'larger block around an ad slot']; // e.g. a tall rail: ad + video + more
  if (d.frame && f && siteLinks >= 2 && f.textLen >= 60) return ['F8', 'site content around an ad slot'];
  // A row that mixes the site's own stories with paid ones ("Explore news for you" feeds):
  // hiding the row would hide the site's stories too.
  // Two or more different pages on the site means several items, not one ad card; links that go
  // through the site (tracking redirects) hide the paid items' real hosts, so an other-site link
  // isn't required when the distinct-target count is known.
  if (f && f.textLen >= 120 && (f.siteTargets !== undefined ? f.siteTargets >= 2 : siteLinks >= 2 && d.links.offsite >= 1))
    return ['F9', 'site’s own stories mixed with paid ones'];
  // A long block of text whose only disclosure sits outside it (a caption or heading above):
  // on article pages the "Advertisement" caption of an empty slot is often the nearest label
  // to the next paragraph. Labels in the region's own content still count.
  if (d.label && (d.label.source === 'caption' || d.label.source === 'heading') && !d.frame && f && f.textLen >= 400)
    return ['F10', 'long text; the label above belongs to something else'];
  // A picture that links only to the site's own pages, with no disclosure, no frame and no
  // text: a story thumbnail or the site's own promo. (Audit: Ars Technica's story images.)
  if (d.kind === 'banner' && !d.label && !d.frame && d.links.total >= 1 && f && f.textLen < 20 && !hasOffsiteEvidence(d))
    return ['F11', 'picture linking to the site’s own page'];
  // An ad slot (a frame in a box named like an ad) that happens to sit in a list of the site's items.
  if (LIST_KINDS.has(d.kind) && !(d.frame && f?.adName)) {
    const ownLabel = d.label && d.label.source !== 'heading';
    if (!ownLabel && (d.peersLabelled ?? 0) > 0) return ['F6', 'unlabelled item among labelled ones'];
    if (!d.label && !hasOffsiteEvidence(d)) return ['F6', 'site’s own list item'];
    // Unlabelled item in a feed where most items link out too: ordinary posts/results.
    if (!d.label && (d.peers ?? 0) >= 3 && (d.peersOffsite ?? 0) >= (d.peers ?? 0) * 0.5) return ['F6', 'ordinary item; its neighbours link out too'];
    // A directory can link to services hosted elsewhere. A single
    // picture with a short caption has no independent evidence of sale,
    // even in a template whose CSS names also occur on adverts. Apply
    // the same copy limit as logo cells, including in mixed text grids.
    if (!d.label && !d.frame && d.images === 1 && d.links.total === 1 &&
        (d.peers ?? 0) >= 2 && (f?.textLen ?? d.text.length) <= 40 &&
        !AD_INFO_NAME.test(d.text.trim()))
      return ['F6', 'unlabelled picture link in a list'];
  }
  return null;
}

/** Independent evidence that permits a hide. Returns [rule, reason] or null. */
export function permitted(d: CandidateDescriptor): [string, string] | null {
  const f = d.facts;
  const l = d.label;
  const frameLike = d.kind === 'iframe' || d.kind === 'banner' || !!d.frame || !!f?.adSize;
  if (l && l.strength === 'strong') {
    if (l.source === 'own' || l.source === 'pseudo' || l.source === 'aria') return ['P1', `disclosure label “${l.text}”`];
    if (l.source === 'caption' && frameLike) return ['P1', `“${l.text}” caption on an ad slot`];
  }
  if (l && hasOffsiteEvidence(d)) return ['P2', `label “${l.text}” + other-site ${d.frame?.offsite ? 'frame' : 'links'}`];
  const fr = d.frame;
  if (fr && (fr.offsite || !fr.host) && !fr.fullscreen && (fr.embed === null || fr.embed === 'ad')) {
    if (fr.embed === 'ad') return ['P3', `frame titled “${fr.title.slice(0, 30)}”`];
    if (f?.adSize) return ['P3', `${fr.host || 'scripted'} frame in an ad-slot size`];
    if (f?.adName) return ['P3', `${fr.host || 'scripted'} frame in a slot named like an ad`];
  }
  if (!LIST_KINDS.has(d.kind) && !fr && f && d.links.total > 0 && offsiteShare(d) >= 0.8 && f.offsiteHosts <= 2 && f.textLen <= 260 && (d.images > 0 || f.adSize)) {
    return ['P4', `promo block linking to ${d.links.hosts[0] ?? 'another site'}`];
  }
  return null;
}

/**
 * Built-in model: does a hide ALSO need a PERMIT rule? Chosen by measurement
 * (training/train/train.py picks the policy with the higher cross-validated recall at 99.5%
 * precision and records it in the weights; a unit test keeps this constant in step). On the
 * round-3 data the model alone kept the same precision at much higher recall (held-out sites:
 * recall 0.75 vs 0.55), because many real ads carry no structural evidence a rule can see.
 * The FORBID rules still apply whatever the model says.
 */
export const BUILTIN_REQUIRES_PERMIT = false;

/** Built-in probability needed to hide an unnamed, unlabelled frame from another site. */
export const UNNAMED_FRAME_AT = 0.998;

/**
 * Decide without the model when no answer could lead to a hide. Returns the final decision,
 * or null when the model must be asked.
 */
export function precheck(d: CandidateDescriptor, backend: 'builtin' | 'server' = 'server', _reader = false): Decision | null {
  const no = forbidden(d);
  if (no) return { action: 'keep', rule: no[0], reason: `kept: ${no[1]}` };
  if (backend === 'builtin' && !BUILTIN_REQUIRES_PERMIT) return null;
  if (!permitted(d)) return { action: 'keep', rule: 'no-evidence', reason: 'no ad evidence; model not asked' };
  return null;
}

/** Hybrid: which built-in "unsure" regions may be sent to the model server for a second opinion. */
export function hybridEligible(d: CandidateDescriptor): boolean {
  return !forbidden(d) && !!permitted(d);
}

const who = (j: Judgement) => (j.source === 'builtin' ? 'built-in model' : j.source === 'server' ? 'server model' : 'model');

const pct = (j: Judgement) => `${Math.round((j.pAd ?? j.p) * 100)}%`;

export function decide(d: CandidateDescriptor, j: Judgement, threshold: number): Decision {
  const no = forbidden(d, j);
  // Even in an experimental build an extra model cannot cancel a keep.
  if (!no && j.verdict !== 'keep' && readerAd(d, j)) return { action: 'hide', rule: 'L5', reason: `label “${d.facts!.gateLabel!.text}” read as a disclosure · reader ${Math.round(j.reader!.p * 100)}%` };
  if (!no && bareSlot(d)) return { action: 'hide', rule: 'L6', reason: `empty slot labelled “${d.facts!.gateLabel!.text}”` };
  if (j.verdict === 'keep') return { action: 'keep', rule: 'model', reason: `${who(j)}: not an ad` };
  if (no) return { action: j.verdict === 'ad' && !(j.reader && no[0] === 'F6') ? 'unsure' : 'keep', rule: no[0], reason: `kept: ${no[1]}` };
  // A whole unit carrying its own disclosure: the label decides unless the model is sure it is not an ad.
  if (ownsDisclosure(d, j)) return { action: 'hide', rule: 'L1', reason: `disclosure label “${d.label!.text}” on this unit · ${who(j)} ${pct(j)}` };
  if (adTitledFrame(d)) return { action: 'hide', rule: 'L2', reason: `frame titled “${d.frame!.title.slice(0, 40)}” · ${who(j)} ${pct(j)}` };
  if (frameModelAd(d, j)) return { action: 'hide', rule: 'L4', reason: `frame shows an ad creative · frame model ${Math.round(j.frame!.p * 100)}%` };
  if (sponsoredRail(d)) return { action: 'hide', rule: 'L3', reason: `link rail titled “${d.label!.text}”, links to other sites · ${who(j)} ${pct(j)}` };
  if (j.verdict !== 'ad') return { action: 'unsure', rule: 'model', reason: `${who(j)} unsure` };
  // An unnamed, unlabelled frame from another site (a map, a booking widget, or an ad slot
  // with no name): the model alone must be near certain.
  if (j.source === 'builtin' && d.frame?.offsite && !d.label && !d.facts?.adName && d.frame.embed !== 'ad' && (j.pAd ?? j.p) < UNNAMED_FRAME_AT)
    return { action: 'unsure', rule: 'frame', reason: `${who(j)} ${pct(j)}; an unnamed frame needs more certainty` };
  // The built-in model's 'ad' already passed its own trained threshold; the user's threshold is for servers.
  if (j.source !== 'builtin' && j.p < threshold) return { action: 'unsure', rule: 'threshold', reason: `model ${Math.round(j.p * 100)}% < threshold` };
  const yes = permitted(d);
  if (!yes) {
    if (j.source === 'builtin' && !BUILTIN_REQUIRES_PERMIT) return { action: 'hide', rule: 'model', reason: `${who(j)} ${pct(j)}` };
    return { action: 'unsure', rule: 'no-evidence', reason: `${who(j)} said ad, no independent evidence` };
  }
  return { action: 'hide', rule: yes[0], reason: `${yes[1]} · ${who(j)} ${pct(j)}` };
}
