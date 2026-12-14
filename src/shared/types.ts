/**
 * Types shared by every extension context.
 *
 * Trust boundaries:
 *  - Content scripts build `CandidateDescriptor`s from page data (untrusted).
 *  - Only the service worker talks to a model backend.
 *  - The model only ever returns `{ id -> verdict }`; it never sees or returns
 *    selectors, URLs or actions.
 */

import type { SiteRules } from './userRules.ts';

export type Verdict = 'ad' | 'keep' | 'unsure';

/** What the model said about one candidate. `p` is the confidence in `verdict` (0..1). */
export interface Judgement {
  verdict: Verdict;
  p: number;
  /** Probability that the region is an ad, when the backend produces one (the built-in model does). */
  pAd?: number;
  /** Who produced the verdict: the built-in model, a model server, or the user's own correction. */
  source?: 'builtin' | 'server' | 'user';
  /** Round 7: the built-in frame model's probability for a frame region, and its hide threshold (rule L4). */
  frame?: { p: number; at: number };
  /** Round 7: the reader model's probability (labelled units only, when the reader ships and answered in time). */
  /** The reader's P(advert), and the thresholds it ships with (policy L5); no thresholds, no effect. */
  reader?: { p: number; atBand?: number; atVeto?: number };
}

export type CandidateKind =
  | 'iframe' // an iframe/embed and its tight wrapper
  | 'card' // one item of a repeated list/feed
  | 'odd-card' // an item inside a repeated list that does not look like its siblings
  | 'overlay' // fixed/sticky bar or box
  | 'banner' // a banner-shaped block (common ad slot proportions)
  | 'labelled' // a block carrying a disclosure-style label
  | 'offsite' // a block whose links mostly leave the site (discovery reason)
  | 'link-block' // how an 'offsite' region is presented to the model (neutral name)
  | 'picked'; // something the user hid with "Hide this" (never sent to a model)

export type LabelPlacement = 'top' | 'bottom' | 'inside' | 'attribute';

/**
 * Where a disclosure label was found. Only some sources count as the region's own disclosure:
 *  own      visible text of a small element inside the region (incl. per-letter spans)
 *  pseudo   CSS ::before/::after content inside the region
 *  aria     aria-label/title of a small element inside the region
 *  caption  a short caption element immediately before the region ("Advertisement" above a slot)
 *  heading  the heading of the list/widget the region belongs to ("You may also like")
 * Link text ("Advertising" in a footer, "Partner Content" in a menu) and text inside
 * navigation are never recorded as labels.
 */
export type LabelSource = 'own' | 'pseudo' | 'aria' | 'caption' | 'heading';

export interface LabelInfo {
  text: string;
  where: LabelPlacement;
  strength: 'strong' | 'weak';
  source: LabelSource;
}

/**
 * Round 7: what a child frame says about itself. Computed by Winnow's content script inside
 * the frame (src/content/frameSelf.ts), relayed through the service worker to the parent
 * document, and merged over nested frames (an ad creative often sits two to four frames
 * deep). Only counts and yes/no facts; no text, URLs or hosts leave the frame.
 */
export interface FrameSelf {
  /** Frames between this one and the top (1 = a direct child of the page). */
  depth: number;
  /** Its origin differs from its parent's / from the top page's. */
  xParent: boolean;
  xTop: boolean;
  /** about:blank, srcdoc or a script-written document. */
  blank: boolean;
  /** Element count and visible text length of its own document. */
  elements: number;
  textLen: number;
  /** Share of the frame's viewport covered by its largest clickable that wraps media (0–1). */
  cover: number;
  /** Links: total; leading to a registrable domain other than the frame's and the page's; redirect-shaped. */
  links: number;
  linksThird: number;
  linksRedirect: number;
  /** Links to the top page's own site (its stories in a feed frame). Optional: older reports lack it. */
  linksSite?: number;
  /** The document explicitly reports that its contents are still loading. */
  loadingContent?: boolean;
  /** Independent feed navigation or an action in place of a commercial destination. */
  independentContent?: boolean;
  /** A completed, script-free, short text creative with a direct sales pitch. */
  staticOffer?: boolean;
  /** A complete text offer labelled Advertisement with one buying action. */
  disclosedOffer?: boolean;
  /** Short, inert text in a thin banner frame. No scripts, widgets or media. */
  staticBanner?: boolean;
  /** A script-free frame with a covering merchant link and a separate ad disclosure icon. */
  disclosedClick?: boolean;
  /** Longest run of look-alike items of 80×80 px or more (a feed or carousel). Optional. */
  items?: number;
  /** A small linked icon in a corner (the "why this ad" pattern). */
  infoIcon: boolean;
  /** A small close/report control in a corner. */
  closeCtl: boolean;
  /** Short call-to-action text ("Shop now", "Mehr erfahren"). */
  cta: boolean;
  /** Visible media (img, picture, canvas, video, svg) covering at least a fifth of the viewport. */
  media: boolean;
  /** Controls that mark a widget, not an advert. */
  inputs: number;
  password: boolean;
  mapCtl: boolean;
  playerCtl: boolean;
  chart: boolean;
  pager: boolean;
  longText: boolean;
  /** Nothing visible inside: an unfilled slot. */
  empty: boolean;
  /** Frames inside it that reported (any depth). */
  kids: number;
  /** Sent while the frame (or one inside it) was still filling in: no hide rests on it. */
  early?: boolean;
  /** An early report of a frame that has finished loading and stopped changing (round 10, G4). */
  quiet?: boolean;
}

/** What an embedded frame says it is (from its title/aria-label), when it says. */
export type EmbedKind = 'ad' | 'media' | 'social' | 'map' | 'comments' | 'other';

export interface FrameInfo {
  host: string;
  offsite: boolean;
  /** Frame title or aria-label, cleaned and short ('' when absent). */
  title: string;
  /** Classified from the title; null when untitled. */
  embed: EmbedKind | null;
  /** Allowed both protected media and picture-in-picture: the permissions of a video player's embed code. */
  player?: boolean;
  /** allowfullscreen / allow="fullscreen": a player, not an ad slot. */
  fullscreen: boolean;
  /** Round 7: the frame's own report, merged over its nested frames (absent until it reports). */
  self?: FrameSelf;
}

/**
 * Structural facts used by the decision policy (src/shared/policy.ts). Computed in the
 * content script from the DOM. Not sent to the model.
 */
/** Kinds of evidence that a disclosure word marks a placement (content/placement.ts). */
/** How the label's unit shows it is a placement; 'gate' = the learned gate alone (round 6). */
export type Placement = 'frame' | 'slot' | 'offsite' | 'repeated' | 'gate';

export interface RegionFacts {
  /** Size within a few px of a standard IAB ad slot. */
  adSize: boolean;
  /** Class/id tokens of the region or its frame include ad/ads/advert/sponsor… */
  adName: boolean;
  /** Sits inside the article body flow (between paragraphs of the main text). */
  inArticle: boolean;
  /** Same-site navigation-like link list (menus, footers, "More from…" columns). */
  linkList: boolean;
  /** A dialog, alert, modal or consent-style box. */
  dialog: boolean;
  /** Form controls, or two or more buttons. */
  form: boolean;
  /** Contains a video/audio element or a full-screen-capable frame. */
  player: boolean;
  /**
   * The region owns its disclosure label and its players are part of the advert: a sponsored
   * brand's clip beside its product card, with the label outside the player (dom.ts
   * `playerIsPartOfUnit`). Rule F4 doesn't protect such a player.
   */
  playerInAd?: boolean;
  /**
   * Round 5: the evidence that the region's disclosure word marks a placement (content/
   * placement.ts): an ad frame, a slot named like an ad or an empty slot, links that leave the
   * site (directly or through a click redirect), or a look-alike item whose neighbours carry no
   * such word. Absent: no strong label, or the word is content.
   */
  placement?: Placement;
  /** Distinct other-site link hosts. */
  offsiteHosts: number;
  /** Distinct same-site pages linked (an image and headline to one story count once). */
  siteTargets?: number;
  /** Visible text length. */
  textLen: number;
  /** Height of the frame inside the region / height of the region (1 when there is no frame). */
  frameShare?: number;
  /**
   * The region is the unit its own strong, visible disclosure label belongs to: the label is
   * inside it, no other label shares it, and it is neither a container of several items nor a
   * fragment of a larger repeated item (src/content/units.ts).
   */
  labelUnit?: boolean;
  /** Diagnostics: why a disclosure word found in the region was not kept as its label. */
  labelDrop?: string;
  /** The label as found before any rule dropped it, and the gate's features for it (content/gate.ts). */
  gateLabel?: LabelInfo;
  /** The gate kept the label but is less sure (between midAt and adAt): ownership also needs the model's 'ad'. */
  gateMid?: boolean;
  gateX?: number[];
  /** The gate's probability that the label discloses this unit as paid. */
  gate?: number;
  /** The region's strong label belongs to one of several items inside it (or another label shares it). */
  labelContainer?: boolean;
  /** Heading over the region's row of look-alike items (when the region is one of them). */
  /** An empty, unnamed, unlabelled box placed by coordinates: a map tile, a chart piece (F21). */
  placedBlank?: boolean;
  /** A filled or reserved slot with independent content beside it (F23). */
  slotAndSite?: boolean;
  /** An unlabelled card whose source line is the site's own name: its own story in a paid widget (F22). */
  ownStory?: boolean;
  /** A source line of the site within a labelled multi-item widget. */
  mixedStories?: boolean;
  /** A sponsorship status on the site's fundraising cards. */
  sponsorshipAppeal?: boolean;
  /** One of a row of plain logos, or the row itself (content/logos.ts, F20). */
  logos?: boolean;
  groupHeading?: string;
}

/**
 * Compact, model-facing description of one removable region.
 * Built in the content script (src/content/describe.ts), serialised to text in
 * src/shared/descriptor.ts. Contains no full URLs, no form values and no selectors.
 */
export interface CandidateDescriptor {
  kind: CandidateKind;
  tag: string;
  w: number;
  h: number;
  /** Coarse position on the page, e.g. "top-right", "middle-center". */
  pos: string;
  fixed: boolean;
  /** Visible text excerpt, whitespace-collapsed, URLs reduced to hosts. */
  text: string;
  label: LabelInfo | null;
  links: { total: number; offsite: number; hosts: string[] };
  frame: FrameInfo | null;
  images: number;
  alts: string[];
  /** A few readable class/id tokens of the region itself. */
  tokens: string[];
  /** How this region differs from its neighbours, in a few words. */
  context: string;
  /** For list items: how many similar sibling items carry a disclosure label (not sent to the model). */
  peersLabelled?: number;
  /** For list items: how many similar sibling items link mostly off-site (not sent to the model). */
  peersOffsite?: number;
  /** For list items: number of similar items compared. */
  peers?: number;
  /** Structural facts for the decision policy (not sent to the model). */
  facts?: RegionFacts;
}

export interface CandidateIn {
  /** Batch-local id such as "c3". Only ids sent in the batch are accepted back. */
  id: string;
  d: CandidateDescriptor;
}

export interface PageContext {
  /** Hostname of the frame the candidates come from. */
  host: string;
  /** Page title, truncated. Untrusted. */
  title: string;
  lang: string;
}

export interface JudgeBatch {
  candidates: CandidateIn[];
  context: PageContext;
}

export interface BatchTag {
  tabId: number;
  frameId: number;
  /** Random id chosen by the content script when the document loads. */
  docId: string;
  /** Incremented by the content script on same-document navigations. */
  generation: number;
  batchId: number;
}

// ---------------------------------------------------------------- messages

/** Content script → service worker. */
export type ContentToSw =
  | { type: 'hello'; docId: string; url: string; top: boolean; title: string; build?: string }
  /** stage 'server': a hybrid second opinion for regions the built-in model was unsure about. */
  | { type: 'judge'; docId: string; generation: number; batchId: number; batch: JudgeBatch; stage?: 'server' }
  | { type: 'report'; docId: string; state: FrameReport }
  | { type: 'correction'; docId: string; logIds: string[]; correction: 'not-ad' | 'hide-again' }
  /**
   * The user's own decision, remembered for the site: 'keep' ("Not an ad"), 'unkeep' ("Hide
   * again" after "Not an ad"), 'hide' ("Hide this"). `forget` removes a "Hide this" rule by id.
   */
  | {
      type: 'userRule';
      docId: string;
      /** 'forget': only drop the rule named by `forget` (Undo after "Hide this"). */
      action: 'keep' | 'unkeep' | 'hide' | 'forget';
      rule: { sig: string; shape: string; path?: string; strip?: true; player?: true; popup?: boolean; text: string };
      forget?: string;
      logIds?: string[];
      descriptor?: CandidateDescriptor;
    }
  | { type: 'navigated'; docId: string; generation: number }
  /** A child frame asks whether to describe itself at all (no: the page is on "Never run on"). */
  | { type: 'frameCheck' }
  | PlayerWatchMessage
  /** A child frame large enough to be scanned itself asks for the whole content script (round 10). */
  | { type: 'frameFull' }
  /** The top document is being left (pagehide): its counts no longer describe the tab. */
  | { type: 'bye'; docId: string }
  /** Esc pressed in a child frame: closes the top frame's picker if it is open (round 9). */
  | { type: 'pickerEsc' }
  /** A "Hide this" rule could not be applied: has the user been told already? Records it (F6). */
  | { type: 'ruleTold'; id: string }
  /** A pop-up rule was applied on this visit: on how many visits has it been now (round 10)? */
  | { type: 'ruleApplied'; id: string; reversed?: boolean }
  /** Round 7: a child frame's self-description, stored under a random token; `kids` are tokens of its own child frames. */
  | { type: 'frameSelf'; token: string; self: FrameSelf; kids: string[] }
  /** Round 7: the parent asks for the merged reports of the frames that sent it these tokens. */
  | { type: 'frameSelfGet'; tokens: string[] };

/** Response to `hello`. */
export interface HelloResponse {
  run: RunDecision;
  threshold: number;
  highlightOnly: boolean;
  debug: boolean;
  /** Most regions tracked at once in one document (a live budget, not a lifetime cap). */
  maxCandidates: number;
  /** Which model judges: paces requests (the built-in model needs no slow start). */
  backend: 'builtin' | 'server';
  /** Built-in model + model server second opinion on the regions it is unsure about. */
  hybrid: boolean;
  /** The user's own "Not an ad" / "Hide this" decisions for this site. */
  userRules?: SiteRules;
}

export interface RegionError {
  code: BackendErrorCode;
  message: string;
}

/**
 * Answer to a `judge` message. Each region is judged by its own model request, so one
 * region can fail (listed in `errors`) while the others succeed.
 */
export type JudgeResponse =
  | {
      ok: true;
      verdicts: Record<string, Judgement>;
      errors: Record<string, RegionError>;
      logIds: Record<string, string>;
      ms: number;
      model: string;
      /** Hybrid: ids the built-in model was unsure about; send them again with stage 'server'. */
      escalate?: string[];
    }
  | { ok: false; error: BackendErrorCode; message: string; stale?: boolean };

/** Service worker / popup → content script. */
/** Temporary, tab-local coordination for one manually hidden player.
 * No URL, control label or field value travels between documents. */
export type PlayerWatchMessage =
  | { type: 'playerWatch'; id: string; index: number | null }
  | { type: 'playerSignal'; id: string; changed: boolean | 'candidate' };

export type SwToContent =
  | PlayerWatchMessage
  | { type: 'run'; via?: 'shortcut' | 'popup' }
  | { type: 'stop' }
  | { type: 'halt' }
  | { type: 'reveal'; on: boolean }
  | { type: 'settings'; hello: HelloResponse }
  | { type: 'getState'; forDocument?: string }
  /** Start the "Hide this" picker. */
  | { type: 'pick' }
  | { type: 'pickerEsc' }
  /** Show the pop-ups the user's rules hid here, for this visit (toolbar popup, round 10). */
  | { type: 'showPopup' }
  /** Round 7 (M6): the page's scan has started; waiting child frames may describe themselves. */
  | { type: 'frameGo' }
  /** Debug only: every tracked region with descriptor, verdict and decision (used by npm run audit). */
  | { type: 'dump' }
  /**
   * Debug only: discover and describe every region in the document as a fresh scan would,
   * with the policy precheck, and tag each element with data-winnow-probe=<index>
   * (used by the training crawl, training/collect/crawl.mjs).
   */
  | { type: 'probe' };

export type FramePhase = 'idle' | 'scanning' | 'done' | 'error' | 'off';

export interface FrameReport {
  phase: FramePhase;
  /** `scanning`, but only parts the page added after a finished scan: the badge and the popup say nothing of it. */
  again?: boolean;
  hidden: number;
  /**
   * Of `hidden`, how many were empty ad slots: a caption such as "Advertisement" over nothing
   * (src/content/emptySlot.ts). Shown apart from filled adverts; the badge counts both.
   */
  empty?: number;
  /** Of `hidden`, how many the user hid (picks and "Hide this" rules): not called adverts. */
  byYou?: number;
  /** A scan has run on this page (false when only the user's own hides were applied). */
  scanned?: boolean;
  judged: number;
  candidates: number;
  unsure: number;
  revealed: boolean;
  /** Of hidden, how many are temporarily shown for correction. */
  reviewing?: number;
  error?: string;
  errorCode?: BackendErrorCode;
  /** Regions whose model requests failed twice; they stay visible. */
  failed: number;
  /** The live-region budget was reached: some regions were not checked. */
  limited: boolean;
  /** Hides the page keeps undoing (shown again by the page); Winnow re-applies them after a pause. */
  contested?: number;
  /** Debug only: per-candidate visible→verdict latency samples in ms. */
  latencies?: number[];
  /** The user stopped the scan (popup → Stop); what was hidden stays hidden. */
  stopped?: boolean;
  /** The user's pop-up rules applied in this document, by id, and those shown again for this visit. */
  popups?: string[];
  popupsShown?: string[];
  popupsSkipped?: string[];
}

export interface RunDecision {
  /** false when a "Never run on" rule matches: the content script does nothing at all. */
  enabled: boolean;
  /** true when the page should be scanned automatically. */
  auto: boolean;
  reason: 'never-rule' | 'always-rule' | 'auto-mode' | 'manual-mode' | 'unsupported' | 'cross-site-frame';
  /** The rule that matched, if any. */
  rule?: string;
}

export type BackendErrorCode =
  | 'unreachable'
  | 'auth'
  | 'model-missing'
  | 'timeout'
  | 'bad-output'
  | 'thinking'
  | 'server-error'
  | 'not-configured'
  | 'aborted'
  | 'stale';

/** Popup → service worker. */
export type PopupToSw =
  | { type: 'popupState'; tabId: number; opening?: boolean }
  | { type: 'runTab'; tabId: number; via?: 'shortcut' | 'popup' }
  | { type: 'pickTab'; tabId: number }
  | { type: 'showPopupTab'; tabId: number }
  | { type: 'haltTab'; tabId: number }
  | { type: 'listRules' }
  | { type: 'removeRule'; id: string | 'all' }
  | { type: 'dismissMigration' }
  | { type: 'revealTab'; tabId: number; on: boolean }
  | { type: 'siteRule'; tabId: number; action: 'pause' | 'resume' | 'always' | 'unalways' }
  | { type: 'testConnection' }
  | { type: 'listModels' }
  | { type: 'backendStatus' }
  | { type: 'setThreshold'; value: number }
  | { type: 'settingsChanged' }
  | { type: 'stats' };

export interface TabSummary {
  tabId: number;
  url: string;
  host: string;
  supported: boolean;
  run: RunDecision;
  phase: FramePhase;
  hidden: number;
  /** Of `hidden`, empty ad slots (see FrameReport.empty). */
  empty: number;
  /** Of `hidden`, what the user hid (picks, "Hide this" rules): not called adverts. */
  byYou?: number;
  /** A scan has run in at least one of the tab's frames. */
  scanned?: boolean;
  judged: number;
  candidates: number;
  unsure: number;
  revealed: boolean;
  /** Of hidden, how many are temporarily shown for correction. */
  reviewing?: number;
  error?: string;
  errorCode?: BackendErrorCode;
  failed: number;
  limited: boolean;
  /** Hides the page keeps undoing; Winnow re-applies them after a pause (M4). */
  contested?: number;
  /** Has a content script answered for this tab's top frame? */
  connected: boolean;
  /** When the last report from any of the tab's frames arrived (ms since epoch; 0 = never). */
  reportedAt: number;
  /** The user stopped the scan (N13). */
  stopped?: boolean;
  /** The user's pop-up rules applied on this page, by id, and those shown again for this visit. */
  popups?: string[];
  popupsShown?: string[];
  popupsSkipped?: string[];
  /** The tab's page is still loading (N14). */
  loading?: boolean;
}
