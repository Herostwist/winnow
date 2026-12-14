# Winnow architecture

Winnow is a Manifest V3 extension with three parts: a content script that finds candidate
regions, a service worker that owns the model (by default a small classifier shipped inside
the extension; optionally a local model server), and a set of UI pages. No filter lists, host
lists or selector lists exist anywhere in the code. The model never sees or produces CSS
selectors. It sees a short text description of one region and answers with one word.

```
 page (each frame)                     service worker                          model server
┌───────────────────────┐ hello/judge ┌────────────────────────────┐  HTTP   ┌──────────────┐
│ content script        │────────────▶│ settings + site rules      │────────▶│ OpenAI-compat│
│  discover → describe  │             │ scheduler (N at once,      │         │ /v1/chat/... │
│  policy precheck      │             │   round-robin over tabs)   │◀────────│ (local)      │
│  apply / undo         │◀────────────│ backend: builtin (default) │         └──────────────┘
│  your corrections     │             │   | server | builtin+server│   (optional)
│  overlay (shadow DOM) │  verdicts   │ badge, tab state, log      │
└───────────────────────┘             └────────────────────────────┘
                                              ▲   popup / options / onboarding
```

## Source layout

| Path | What it does |
|---|---|
| `src/content/dom.ts` | Generic DOM helpers: label text, navigation and dialog detection, IAB ad-slot shapes, embed titles, off-site checks, protected regions, `yieldToMain`. |
| `src/content/discover.ts` | Candidate discovery in three time-sliced passes (seeds → regions → filter and dedupe), including open shadow roots. |
| `src/content/describe.ts` | Turns a region into a `CandidateDescriptor`: text, label and where it sits, links, frame, structural facts, neighbour context. |
| `src/content/index.ts` | The `Winnow` controller: scanning, the request queue, applying decisions, undo, mutations, SPA navigation. |
| `src/content/picker.ts` | "Hide something Winnow missed": the element picker (a transparent top-layer cover that takes every pointer event), gaps in lists and grids, and the shape/path fingerprints used by corrections. |
| `src/content/popupUnit.ts` | A site's pop-up as one unit (box, backdrop, scroll lock): finding it, removing it whole, and checking that the page is usable afterwards (round 8). |
| `src/content/overlay.ts` | Highlight and reveal outlines in a shadow root (tags never overlap; on boxes under 220 px the tag wraps). |
| `src/content/emptySlot.ts` | Tells empty ad slots (a caption over nothing) apart from filled adverts, for the popup's counts. |
| `src/shared/policy.ts` | **The decision policy**: FORBID and PERMIT rules, `precheck` and `decide`. |
| `src/shared/features.ts` | Features for the built-in model (dense facts + hashed tokens). The same code runs in training. |
| `src/shared/builtinModel.ts` | Scores a region with the shipped weights (tree ensemble or logistic regression), in plain TypeScript. |
| `src/shared/userRules.ts` | The user's corrections ("Not an ad", "Hide this"): per-site rules with expiry. |
| `src/shared/urls.ts` | Resolves same-site redirect links (`/l/?uddg=…`, `/ck/a?u=…`) to their real destination host. |
| `src/shared/labels.ts` | The disclosure vocabulary (strong and weak labels, many languages). |
| `src/shared/descriptor.ts` | **The only serializer.** It turns descriptors into the text the model reads. |
| `src/shared/prompt.ts` | System prompt, user message, JSON schema and verdict mapping. |
| `src/shared/validate.ts` | Strict parsing of model output (also strips reasoning blocks). |
| `src/shared/patterns.ts`, `psl-data.ts` | Site-rule matching and the site key (registrable domain from the bundled Public Suffix List). |
| `src/shared/settings.ts` | Settings schema and defaults. |
| `src/shared/labellog.ts` | Opt-in IndexedDB label log. |
| `src/background/index.ts` | Service worker: messages, tab state, badge, popup and options API. |
| `src/background/scheduler.ts` | Request queue, concurrency, deadlines, stale-answer rejection. |
| `src/background/backends/` | `ModelBackend` interface, the `builtin` and `server` backends, and the factory. |
| `assets/model/winnow-gbm.json` | The shipped weights (copied to `dist/model/`). How they are made: [TRAINING.md](TRAINING.md). |
| `src/background/testConnection.ts` | "Test connection", written against the `ModelBackend` interface only. |
| `src/ui/` | Popup, options and onboarding pages (shared `ui.css` tokens, light and dark themes). |

## 1. Candidate discovery (content script)

Discovery uses only generic structural signals. It is time-sliced: it yields to the main
thread whenever a slice has run for about 6 ms, and de-duplication walks ancestors (linear
in regions × depth) instead of comparing every pair.

**Pass 1: seeds.** One walk over the document and its open shadow roots collects:

- iframes and embedded frames;
- fixed and sticky boxes;
- disclosure labels: an element whose own text (or `::before`/`::after` content, or text
  split over several leaf children such as "S p o n s o r e d") is a label from
  `labels.ts`, or a sentence-length affiliate disclosure. Link and button text, and text
  inside navigation, menus and site footers, never counts;
- boxes with standard IAB ad-slot sizes (300×250, 728×90, …);
- anchors that leave the site;
- groups of siblings that share a structural shape: lists and feeds.

**Pass 2: regions.** Each seed is resolved to the region a person would see as one unit: a
frame expands to its tight wrapper, a label to the unit it belongs to (below), off-site
anchors to the block that holds them, list items stay items.

**Label units (`content/units.ts`).** A visible "Sponsored" or "Anzeige" is the publisher
saying that one thing is paid, so the region for a label is that thing, whole: the product
card, the search result with its sitelinks, the story teaser, the carousel under a
"Sponsored" header. The rules are structural only (no site names, no selectors):

- climb from the label while the parent holds no *other* label in a different look-alike
  item (two labels of one item, such as a "By Sponsored" byline and a badge, count as one);
- the unit is the first ancestor that is a **repeated item**: two or more siblings of the same
  tag, about the same size, with a link or picture, built alike. Shops nest deep (Amazon's
  result item is 17 levels above its label), so the climb goes up to 22 levels;
- from that item, **narrow** to the smallest block that still holds the label: walking down
  the label's branch, a block whose look-alike siblings (each with a picture, or each with a
  heading) link to *other* pages is where the label's own item starts. A row of story cards
  with one differently built sponsored card gives the card, never the row, and this doesn't
  depend on the cards having been laid out alike when the page was scanned;
- a repeated ancestor that holds another list of cards counts only when the label **heads**
  it (top-left, as on a carousel), or when that list's links all go where the rest of the
  unit links (a search ad's sitelinks run through the same click redirect as its title);
- a block with three or more of the **site's own stories** (distinct same-site links titled by
  a heading or a headline-length text), or four or more stories of which some are its own (a
  portal's grid mixing a sister site's stories), is the site's section, never a paid unit,
  unless the label heads it. An invisible label (an `aria-label` on a 1×1 frame) owns nothing;
- an ad-slot-sized block captioned by the label (a 300×600 slot under "PUBBLICITÀ") is the
  unit; a much larger block around it is the site's section. More generally, when the label
  sits in a tile with its own frame or real picture that covers under 40% of a candidate
  holding other real media (a podcast shelf with one ad tile), the candidate is a section;
- a label heads a block only if it isn't the caption of a smaller block of its own (an
  "Advertisement" over a 300×250 slot at the top-left of a story widget heads the slot);
- a caption above a row of linked logos cannot belong to the first link alone.
  A plain "Advertisement" and a single row of off-site image links can be judged
  as a group. A separate heading, local destination or control makes the
  association uncertain. `content/logos.ts` then rejects the shared label,
  leaving the usual logo protection in place;
- a label at the foot of a block, after 150+ characters of the block's text, captions what
  follows (an ad slot after a write-up or a reader's comment) and owns nothing above it;
- where there is no repeated item, a **solo climb** widens the tight block over wrappers that
  add nothing of their own: no other label, no frame/player/form fields, no section heading
  or prose, little text, and no links to new pages. A title block above a strip of tiles
  ("Sponsored · See coffee machines") takes the whole strip.

Description uses the same code (`ownsLabel`): a region *owns* its label when it is that
label's unit (`facts.labelUnit`), and *contains* a labelled item when the label sits in one
of several items inside it or it is a story section (`facts.labelContainer`, rule F14).

**Pass 3: filtering.** Regions that are or contain protected content are dropped: form fields, the
focused element, the main heading or content, dialogs (`<dialog>`, `role=dialog`/
`alertdialog`, `aria-modal`, or a fixed box with two or more buttons and no other-site
frame), consent boxes, same-site link lists (except a unit that owns a strong disclosure
label: a sponsored product row whose title, rating and price are all links), and anything
too large or too small. Nested
regions are deduplicated: a semantic unit (an item, a card, a labelled block) absorbs the
regions inside it only when they make up most of it. A page section or sticky rail that
merely contains a small ad slot is dropped instead, and the slot stays its own region, so the
slot's "Advertisement" label never becomes the section's. (The first real-site audit found
exactly this on cnn.com, ign.com and independent.co.uk; F8 is the policy-side backstop.)
When the live budget can't take every region, those nearest the viewport are admitted first.

Regions near the viewport are queued at once; the rest wait behind an
`IntersectionObserver`, whose arrivals are coalesced (about 150 ms) into one queue pass.
Tabs that are prerendering or hidden don't start scanning until they are shown. The number
of regions tracked at once is a live budget (default 400): regions that leave the page free
their place, and when the budget is reached the popup says so. With the budget full, kept
regions more than four screens from the viewport give their place back, and each screen
scrolled rescans from one screen above to four below. A rescan due while another runs waits
for it (round 7: it used to be dropped, which left the end of a long feed unscanned).

### 1a. The early pass (round 8, decision 8)

The top frame's content script is also injected at `document_start` (a second manifest entry;
child frames get the small `frames.js`, which describes the frame to its parent and, in a frame
large enough to be scanned itself, asks the service worker for `content.js`). In Automatic mode, and on sites in *Always run on*,
it starts an **early pass** while the page is still arriving:

- Round 10: the page knows at `document_start` that Automatic runs there. The service worker
  keeps one registered content script, `auto.js` (a flag, no data), in step with the mode and
  the site lists (`background/autoScript.ts`); sites with a "Not an ad" rule, and patterns
  that Chrome's match patterns cannot express, are left out and wait for the hello. (Content
  scripts cannot read storage, so before this the early pass waited for the hello and lost the
  race with the first paint on fast pages.) The hello is the authority: if it says the page is not in Automatic mode, everything the early pass hid
  is shown again.
- What is already there is looked at as soon as there is a `body`, and a `MutationObserver`
  collects what is added after that; a `requestAnimationFrame` callback looks at it (round 9:
  a page that arrives in parts used to show its first part until the next insertion).
- The look starts with a walk over short text nodes for a strong label word (`earlyLabels`;
  no styles, no layout). With none, nothing more happens. Otherwise discovery runs, without
  yielding, only in the units around the labels in the band from a quarter of a screen above
  the window to a quarter below it. Before interaction, the first three passes can look
  ahead up to four viewport heights from the top if at most 16 rendered labels are in range.
  Off-screen list tiles wait for the full pass to judge their group.
- A found region is hidden at once only when its label and structure decide it: a whole unit
  carrying its own strong disclosure (`ownsDisclosure`, L1), a frame titled as an advert
  (`adTitledFrame`, L2) or a sponsored link rail (`sponsoredRail`, L3), with no FORBID rule,
  no "Not an ad" rule and no protection (`protectedReason`). Everything else waits for the
  model as before.
- Early-hidden regions are tracked like any other and judged by the model in the full pass;
  an answer that keeps one shows it again (counted in `data-winnow-early` in debug mode). An
  outer region found later that holds an early-hidden one is skipped, so a hide is never
  replaced by a larger one.
- Once the reader has started (scrolled, clicked or typed), an early hide in view is held
  (`hold`), like any other automatic hide in view.

An advert that arrives before the settings are known (the first few hundred milliseconds,
more on a busy machine with the service worker asleep) is not covered, and the browser can
produce a first frame before the pass has run, so a labelled advert is *usually*, not always,
hidden before it is drawn. `scripts/debug/early-paint.mjs --dist <build> --loads N` measures
it with Element Timing. Two more are left to the full pass: a region that holds a frame (it is
decided with the frame's own report) and the shown tile of a slider of labelled tiles. Shadow
roots are not entered.

### 1b. Frames describe themselves (round 7)

A direct third-party frame can disclose a text offer inside its own
document. The child verifies a stand-alone “Advertisement” marker, short
price claim and a single purchase button together. It reports one bit.
The parent can reconstruct the standard label for the classifier only
after a settled report and only for the iframe itself. The merchant,
claim and button wording stay in the child. The model can still keep the
frame. A change inside the panel revokes the earlier evidence, even if
only a text node changed. These checks require the child to load, so
the offer can be visible before the decision.

From outside, a page sees a cross-origin frame only as a box with a size, a title and an
address. Winnow's content script also runs inside every frame (`all_frames`), and there a
small frame does nothing but describe itself (`content/frameSelf.ts`):

- **What it reports** (`FrameSelf` in `shared/types.ts`), only counts and yes/no facts:
  - depth, and whether it is cross-origin to its parent and to the top page, or blank;
  - element count and visible text length;
  - visible input count, including custom ARIA selection, text, and range controls.
    A new field can also restore a previously hidden commercial frame. Neither
    selected answers nor entered values are part of the report.
  - how much of it one media-wrapping click-through covers;
  - links: total, to a third site, redirect-shaped, and to the top page's own site;
  - the longest run of look-alike items (a feed or carousel);
  - a "why this ad" icon or close control in a corner, short call-to-action text, large media;
  - widget controls (inputs, a password field, map, player, chart or pager controls, long
    text);
  - whether it is empty, and how many nested frames reported.
- **No text, URLs or hostnames leave the frame.**
- **How it travels.** The frame sends its report to the service worker under a random token
  and tells its parent window only that token. The parent's content script asks the service
  worker for the reports of its frames' tokens, merged over nested frames
  (`shared/frameSelf.ts`), since a creative often sits two to four frames deep. A page can
  see a token but cannot make or change a report. The frame reports at 0, 1.2, 3.5 and 8 s
  after start. A small frame normally drops its message listener after scheduled
  reporting. A collapsed container with nested frames can still receive their tokens.
  A notification alone cannot restore the slot. The parent checks permission and the
  child's stored report for publisher links, form fields or player controls before
  relaying a veto. A replacement document
  without layout can report these same keep signals, but cannot qualify a new offer.
  A loading message or busy state
  prevents treating a service link as a sale. If a previously rendered offer has lost
  its layout, a change to its links or controls can still trigger a check for a replacement.
  The observer checks the first possible replacement on the next task, then
  batches changes at 200 ms intervals and checks permission again. A returning
  offer waits the full interval. The parent discards replies for a detached
  frame or an obsolete token. When a hidden frame reports a publisher link,
  form, player or independent control, its usual checks can run without
  waiting for the next scroll batch. Without layout
  it can only add a keep signal. For a single merchant link covering at least
  70% of the frame that rotates to an independent control or player, the watch can
  continue while the control is visible. If the control disappears and one
  linked picture with a sales action fills the frame again, Winnow measures
  the new content and runs the normal checks, including focus protection.
  It never reuses a hide verdict from the earlier offer. Forms and
  publisher links end this rotation check. The observer sends no link text
  or destinations. The frame hides nothing itself.
  It first asks the service worker, with an empty
  `frameCheck` message, whether Winnow runs on the page (only trusted contexts can read
  settings), and on a "Never run on" page it does nothing else. Reports are dropped when the
  top document leaves (`bye` on pagehide), not when it says hello, so a frame that reports
  before its page can keep its report. A report that lands while its region's description is
  with the model has the region judged again when that answer arrives.
- **How it is used.** The merged report becomes part of the frame region's facts
  (`describe.ts`). Policy rules read it (`shared/policy.ts`):
  - F16 keeps a frame that reports widget controls;
  - F17 keeps frames with links back to the publisher and frames that have yet to show what they contain.
  - L4 hides a frame the frame model (`shared/frameModel.ts`, trained on judged frame
    reports) scores as a creative, when the region is essentially that frame. L4 is off when
    no frame model is bundled.
- Reports stay inside the browser; they are not part of the text descriptor sent to a model
  server.

### 1c. A hide must not destroy the evidence that could reverse it

A hide is made only when no evidence still on its way could reverse it, or it is made in a way that
still lets that evidence arrive. A hidden box has no layout: a frame in it can no longer measure and
report what it shows, and content that joins it is not seen by the reader, who could object.

| Evidence still on its way | What Winnow does |
|---|---|
| What a candidate frame shows | Labelled and unlabelled frames wait up to 1.3 seconds for a settled or quiet report, excluding tracking pixels. Missing reports, blank frames, loading pictures and provider-only links leave the frame visible. A frame with a single linked image and no visible text needs at least three 200 ms observation intervals before a quiet report. It may be the initial image of a publisher feature. A later report triggers a fresh decision. A newer request for the same frame supersedes an older one. A link back to the publisher protects the frame. Completed script-free text offers and short static strips with an explicit ad title can qualify without a click target. The model and other safeguards still apply. |
| The rest of a box while the page is still arriving | The early pass does not hide an element whose end has not arrived (`stillOpen`) |
| Content that joins a box between its early hide and the first scan | The box is compared with what it held when it was hidden; if text or links of the site joined it, it is shown and judged afresh (`held`) |
| Content or a label that changes after the scan | The page is watched; a changed region is forgotten and judged afresh. A change that comes while an answer is awaited is kept until after it |
| A frame that looked like an advert before it settled | Its space is only blanked, so the frame keeps its layout; it closes when the settled report agrees (G4) |

### 1d. A hide takes the advert and its own furniture, nothing of the site's

The region of an advert found by its frame or slot grows to the box around it, so that the label
and the empty wrapper go too. The box may hold only the advert and its furniture: the label, a line
such as "Article continues below this ad", a close or "Why this ad?" control, a link about the
advertising, empty wrappers (`furniture.ts`, `siteBeside`). A link, button, field, heading, share
row, picture or other words are the site's, and the growth stops short of them.

| Step | Rule |
|---|---|
| Growing from a frame or a named slot (`tightWrapper`) | Stops at the smaller box. A product picture of an advert's shape is no slot: its card is its unit |
| A labelled box whose advert is one framed slot (`advertPart`) | Shrinks to the largest box around the frame with nothing of the site's in it |
| A labelled reservation before a creative arrives | A named empty space directly after its caption can identify a smaller branch. F23 protects any independent service beside the reservation. F9 protects a frameless slot that links to multiple publisher paths, even if its own label is strong. |
| A block found for its links, into which an advert was loaded later (F23) | Never hidden; looked at again once, so the advert becomes a region of its own |
| Collapsing the emptied wrapper of hidden items (`emptiedGroup`, `emptyWrapper`) | Only if nothing of the site's is left in it. The title above a row of two or more items that all went goes with them. A collapsed wrapper whose content changes is shown and measured again |

An ordinary saved container rule waits until the parser has finished. If the site adds
content to a previously hidden container, Winnow rechecks its size in the mutation
observer. A container that has grown to cover most of the page is restored. The
rule stays available for removal. A pop-up uses the separate usability checks.

A plain labelled banner can stand inside several empty wrappers. The inner banner keeps the
decision even if the outer box also has banner dimensions. When site content enters a collapsed
group, the mutation observer releases the spare space before the next paint. The individual
adverts retain their hides. A short row waiting on a sibling's local verdict can
stay queued for up to three additional 300 ms batches while it remains below
the viewport. Above it, at most one extra batch is allowed without scrolling.
A scroll flushes items entering view on the next frame. This avoids removing
separate card hides when the entire row can go together.

Paid-links widgets mix the site's own stories among the adverts and send both through a tracker. An
unlabelled card whose source line is the site's own name (the first part of its domain, or
`og:site_name`) is the site's story and stays (F22).

A separate Sponsored badge at the start of a shop's product link can describe that product
when the same link contains its picture and heading. The card needs its own checkout button,
price and delivery information. At least two comparable products must have checkout actions
and no disclosure. A brand before the badge must match the linked title. A separate glossary
link, a heading containing the word, or an appeal for sponsors stays protected.

A shop can also explain directly that merchants pay for the positions marked
“Sponsored”. For compact products with a separate leading badge, Winnow checks
that the explanation belongs to this grid, follows its heading and is printed
in full. Only a small set of intervening filters and inventory summaries are
recognised. The grid needs different prices and at least two ordinary products.
Each card must account for its product, photo, price and checkout, including
cards that the shop has filtered out. A change to the explanation can release
all affected hidden cards on the next update. These checks support the label
decision. They cannot override the model or any keep rule.

Winnow keeps individually captioned picture links separate during review,
even when every picture in a container was hidden. Each picture retains its
correction target. A slider with duplicate hidden slides still represents
one placement.

### 1e. A hidden region is compared as it looks when shown

A page may change something inside a hidden advert every second. Whether that is new content is told
by comparing the region's signature with the one it was judged on, and that signature is read from
the page as drawn: hidden text reads differently (no capitals from its style, no spaces between
blocks). `signaturesAsShown` puts such regions in place, reads them and hides them again in one task,
so nothing of them is drawn. A region the page has emptied stays hidden, because some feeds take their
cards out while a row is out of view and put them back when it is shown; whatever is put in it next is
looked at in the same microtask. Without these two rules the hide repeats for as long as the page is
open (`tests/e2e/calm10.spec.ts`).

A short product carousel can have a disclosure on every item. For a two- to four-item
strip without ordinary peers, each item must independently have one product link, a
picture, a review score, a price and a Sponsored label right beside its checkout.
Require the same opening name, distinct product destinations and different prices.
Extra controls or unrelated text disqualify the strip. This can supply evidence
for the classifier subject to the existing label score, vetoes and model decision.
It never permits hiding a carousel solely on the strength of one item.

A different case is a whole labelled row of products with a disclosure menu.
Its arrows and menu entries can look like extra destinations. The link count
can exclude empty or ad-information buttons that point to `#` only after
finding at least three distinct illustrated campaign links. Closed external
settings and verification links also require complete menu names and no
other destinations in the row. A reading link, including a named fragment,
keeps the menu links in the count for the mixed-row check. This distinction
does not establish that the row is paid. The regular decision still applies.

## 2. Descriptors

`describe.ts` gathers facts; `shared/descriptor.ts` is the only place that turns them into
text:

```
#r kind=card tag=article size=640x180 pos=middle-center
  label: 'sponsored' (top, own text)
  text: 'Northwind Bank — switch today and get £200 …'
  links: 1 (1 to other sites: northwindbank.test)
  images: alt "Northwind card"
  context: item 3 of 8 similar; 2 other items labelled; under heading 'Top stories'
```

Text is collapsed, cut to 160 characters, URLs removed, unpaired UTF-16 surrogates dropped
(a slice through an emoji used to make servers reject the whole request) and quotes
normalised. Links are reduced to hostnames. Form values are never read. Alongside the text,
the descriptor carries structural **facts** for the policy: ad-slot size or name, dialog,
form, player, same-site link list, number of other-site hosts, text length, frame host,
title, embed kind and whether it allows full screen.

## 3. The decision policy (`shared/policy.ts`)

Precision comes first: a wrong hide breaks a page, a missed ad costs a glance. The whole
decision, in order:

1. **Your corrections.** A region you marked "Not an ad" on this site (same content, or the
   same slot) is kept, and no model is asked. Something you hid with "Hide this" is hidden.
2. **FORBID rules** settle a region as *keep* before any model is asked. No model
   verdict overrides them.
3. **Owned disclosure (L1).** A region that is the unit of its own strong, visible label
   (above) is hidden unless the model says *keep*. Since round 6 whether a word is a label
   for its unit at all is decided by the **label gate** (`content/gateModel.ts`): a small
   ensemble (two 300-tree models bundled in the content script) over 87
   features of the (label, unit) pair (`content/gate.ts`: what the label element is, the
   unit's shape, links and frames, where the word sits among look-alike items, the page's
   language and search query). The combined threshold is 0.98. An independently corroborated
   label can still reach the classifier below that threshold. Examples include shop cards,
   a paid range with consistent branding and an outgoing offer with an explicit campaign
   link and printed destination. A publisher's own illustrated teaser can qualify
   when the sole destination names the same paid category as the badge and identifies
   both a campaign and a story. The local check does not add the address to the
   descriptor. A category page, mixed card or link with only a matching query fails
   this check. The word and structure vetoes still apply. Two of
   the features count look-alikes (the same word on the page, neighbours in the list); for an
   unambiguous label of the unit's own over an off-site link they stop counting at a few
   (`ownMerits`, round 9, F9), so the seventeenth such unit is judged like the ninth, while
   "Ad" badges on classified listings keep the caution. Additional
   guards sit on top (`shared/gateGuards.ts`, `content/placement.ts` `chipRow`): a
   word that repeats and varies in the same place across look-alike items is a field value
   ("Advertisement", "Poster", "Handbill" on museum tiles). In a product list
   two different alternative values in the same field are sufficient to reject
   a badge, even for a unique value in a card with checkout. The item's heading being the word
   while its look-alikes have other titles; one chip in a row of chips; a bare "ad" on a
   Turkish or Hungarian page, and "إعلان"/"annonce" (also "announcement") outside an
   ad-shaped box, frame or empty slot. The content-word vetoes (`labelVeto`) still apply. F1–F5, F7, F13 and F14 still apply to it;
   the rules that protect the site's content around ads (F6, F8–F12, F15) don't, because the
   publisher has said this unit is paid and sponsored cards link to the same site by design.
4. **Built-in model** (default): hide when its probability is at least `adAt` (trained
   threshold, 0.951 in the shipped weights) for a region with a strong disclosure label, or
   at least `adAtNoLabel` (0.9975) for one without: the model's confidence alone carries over
   to unseen sites less well than a publisher's label does ([TRAINING.md](TRAINING.md) §5); keep at or below `keepAt`; anything between is
   **unsure and stays visible**. The PERMIT rules are *not* required. That was measured
   (`BUILTIN_REQUIRES_PERMIT`, [TRAINING.md](TRAINING.md) §5): at the same 99.5% precision
   target, requiring a PERMIT rule cut cross-validated recall from 0.86 to 0.76 (round 4), because many real
   ads carry no structural evidence a rule can see. The PERMIT rule that holds is still shown
   as part of the reason.
5. **Server model** (optional, and the hybrid second opinion): hide only when the model says
   `ad` with confidence ≥ the threshold (Settings) **and** a PERMIT rule holds. A general
   language model reading a short description is easier to talk into "ad" than the trained
   classifier, so the evidence requirement stays for it.

Highlight-only mode shows the reason for every outline, e.g. "disclosure label “Sponsored” ·
built-in model 99%" or "kept: site navigation / link list".

| FORBID (the model can't override) | |
|---|---|
| F1 dialog | dialog, alert, modal or consent-style box |
| F2 navigation | a same-site, navigation-like link list |
| F3 form | form controls or two or more buttons |
| F4 player | video/audio, or a frame that allows full screen |
| F5 embed | a frame titled as a video, post, map or comments widget |
| F6 own item | an unlabelled list item among labelled ones, or whose links stay on the site, or whose neighbours link out just as much. With two or more peers, a single unlabelled picture link also stays when its copy fits the 40-character logo limit, unless it carries an ad information name or frame |
| F7 injection | text that addresses the classifier and pushes towards "ad" |
| F9 mixed row | A non-frame candidate containing at least two images and both local and outbound links stays intact, even for short captions. A separately identified advert inside it can still be hidden. Also covers links to two or more *different* pages of the site, with 120+ characters of text (a feed row mixing the site's stories with paid ones). Paid items in such rows often link through the site, so no other-site link is required; an image and headline pointing at one story count as one page, so a single on-site sponsored card is still hidden |
| F8 editorial | long text (300+ characters) with six or more links that stay on the site |
| F10 borrowed label | 400+ characters of text whose only disclosure is a caption or heading *above* it, usually the "Advertisement" caption of an empty slot next to an article paragraph |
| F11 own picture | an unlabelled, frameless picture with almost no text whose links stay on the site: a story thumbnail or the site's own promo. Added after the audit, where the model hid 11 Ars Technica story images; 0 of 459 held-out teacher ads match it |
| F12 own frame | a frame of the site's own (srcdoc, script-written or same-site) with no ad name and no label: a chart, calculator or widget. An unnamed, unlabelled frame from *another* site needs a built-in probability of at least `adAtNoLabel` (0.9975) |
| F13 sponsor thanks | thanks to the site's or a project's sponsors, donors or backers ("Our sponsors", "Become a sponsor"): content about sponsorship, not a placement |
| F14 container | holds a labelled item among other content; or holds the label's own block (its unit or tight block, with its own media or link) as under 60% of itself beside other content; or is a section of the site's stories (three or more of its own, or four or more with some of its own); or its label's tile is a small part of it beside other real media; or its label sits at the foot after 150+ characters of its text (the caption of an ad slot that follows a write-up). A label condemns only the smallest region that holds it |
| F15 picture | a picture that links nowhere, with no frame, no strong label and almost no text: an illustration |

| PERMIT (any one) | |
|---|---|
| P1 disclosure | a strong standalone label in the region's own content (text, CSS pseudo-element, aria-label), or a strong caption right above a frame or ad slot |
| P2 label + off-site | a weak label ("Promotion", "You may also like", an affiliate notice) plus a frame or most links going to another site |
| P3 ad frame | an untitled (or ad-titled) frame from another site or a scripted frame, not full-screen capable, in an ad-slot size or a slot named like an ad |
| P4 promo block | an unlabelled, text-light, non-list block whose links all go to one or two other sites, with an image or in an ad-slot size |

"Named like an ad" (P3, and the slot checks in discovery) uses the generic class/id token
list `AD_NAME_TOKENS` in `src/content/dom.ts`: words such as `ad`, `advert`, `adslot`,
`sponsored`, `billboard`, `mpu`. Three of its entries are the names of one vendor's ad
products rather than generic words: `dfp`, `gpt` and `adsense` (Google). They are there
because so many sites name their slot containers after them. They are matched as whole
class/id tokens, like the rest of the list, and are not network or host rules.

Both rule sets depend only on the descriptor, so `precheck()` settles every region that
could never be hidden **before** any model: a FORBID rule, or, for a server model, no
PERMIT rule. With a server that is most regions on real pages (YouTube watch page: 262
regions, 0 requests). The built-in model scores everything the FORBID rules leave, in
microseconds.

What the FORBID rules cost was measured: in a sample of 617 F-settled regions from held-out
sites, the teacher model called 64 adverts (none of them F11; mostly F8 "site content around an ad slot" and
F6 "site's own list item"). They stay hard guards anyway, because each one guards against a
class of wrong hide that breaks pages.

## 4. Prompt and output contract

The model judges **one region per request** (`SINGLE_SYSTEM_PROMPT`, `PROMPT_VERSION =
winnow-p6`). The region goes into the user message between `<<<REGION (untrusted page
data)` and `REGION END>>>`, and the model answers `{"v":"ad"|"likely"|"unsure"|"keep"}`,
mapped to `ad .95`, `ad .75`, `unsure .5`, `keep .9`. Where a server returns token
log-probabilities, the probability of the answer token is used instead.

Why one region per request: with the 4B model, batches of 12 in three different orders
changed the verdict of 18 of 39 test regions; per-region requests, run twice at different
concurrency and order, changed 0 of 39. Requests run a few at a time (Settings → "Requests
at once", default 4).

`validate.ts` accepts the JSON object, a bare verdict word, or a list-style answer about
the region; it strips closed `<think>` blocks and everything after an unclosed one. Anything
else is `bad-output`, and the region stays visible.

## 5. Service worker and scheduling

- **Settings and rules** live in `chrome.storage.local`, with access restricted to the
  extension's own pages and worker. The API key is stored separately under `secrets`.
  `decideRun(host)` combines the mode with the *Never run on* and *Always run on* rules;
  *Never* always wins. Cross-site child frames don't run their own scan.
- **Scheduler.** A queue of single-region jobs, at most N in flight overall (N from
  settings), round-robin across tabs with the active tab first. Each job has a hard deadline
  (default 20 s). Jobs carry `{tabId, frameId, docId, generation}`; answers for an old
  document or generation are dropped, and regions whose content changed while their request
  was in flight are judged again.
- **Slow start.** Until the first answer arrives on a page, the content script sends one
  region at a time. A local server shares one GPU between parallel requests, so four at once
  all finish late; one alone comes back fast. With the 4B model this moved the eval's first
  hide from 2.6 s to 1.1 s (p50), with the same accuracy. After that, requests run in
  parallel.
- **Failures are per region.** A timed-out or invalid answer marks that region failed after
  one retry; the rest of the page carries on (only a fatal error stops the queue), and the popup reports how many regions
  couldn't be checked and why. Only fatal errors (server unreachable, key refused, model
  missing, not configured) stop the scan until the user retries.
- **Restarts.** MV3 service workers stop when idle. Content scripts register again on their
  next message; per-tab state is mirrored to `storage.session`; the request shape that
  works for a server and model is persisted (below).
- **Badge.** Hidden count, `…` while scanning, `!` on a backend error, grey icon when paused.
- **Tab state belongs to one navigation.** `tabs.onUpdated` fires `loading` for new documents
  and also for same-document URL changes (pushState, hash). Leaving for another site, or for a
  page the browser gives no URL for (`chrome://`, the new-tab page), drops the tab's state and
  badge at once. Otherwise the navigation is *pending* until the new top document reports;
  once the tab has loaded, a one-line `scripting.executeScript` probe looks at what it shows.
  If the content script is still there, it was a same-document change and the counts stand.
  If not, the old counts are dropped, and a document that isn't HTML (a PDF or image viewer)
  or can't be scripted (the Web Store, `file:` without access, error pages) makes the popup
  say "Not available on this page", with no site actions. An ordinary page without the
  content script (a tab opened before Winnow was installed) stays available: *Hide ads*
  injects it.

## 6. Backends

```ts
interface ModelBackend {
  info(): BackendInfo;                         // kind, model, deadline, where
  judge(batch, signal): Promise<JudgeOutcome>;
  status(): Promise<BackendStatus>;
  warmup(): Promise<void>;
  listModels?(): Promise<string[]>;
}
```

`testConnection.ts` and the rest of the worker use only this interface.
`backends/index.ts#getBackend` returns the built-in backend (default) or the server backend.

`backends/builtin.ts` loads `model/winnow-gbm.json` from the extension package once per
service-worker lifetime (a missing or mismatched file is reported in the popup as a broken
install) and scores every region of a message inline: about 0.2–0.3 ms a region in Node,
including feature extraction. The content script sends up to 24 regions per message with no
slow start, so the first hides land about 110–180 ms after a scan starts (§8).

**Hybrid** (built-in + server; off, and not offered in the UI): the worker answers with the
built-in verdicts at once and lists the regions it was unsure about in `escalate`. The content
script sends those back with `stage: 'server'`, two at a time, through the same scheduler as
server mode. Built-in hides are never held up by the server, and when the server fails, the
unsure regions simply stay visible. The code is kept and tested (`tests/e2e/builtin.spec.ts`),
but measurement didn't justify offering it. On held-out sites, asking `Qwen3.5-4B` about the
213 unsure regions (with its PERMIT requirement) added 26 correct hides and **11 wrong ones**:
precision fell from 1.00 to 0.97 for recall 0.75 → 0.81. Without the PERMIT requirement,
precision was 0.84. With an earlier build of the model the 4B server added 22 correct and 18
wrong. The 27B teacher prompt on the same band gave 21 correct and 7 wrong. A
**screenshot second look** (the 4B model shown a crop of each unsure region) was measured
the same way, on an earlier build's unsure band: 29 correct and 10 wrong hides (11 and 6 with a PERMIT rule). It was not built
into the extension.

`backends/server.ts` talks to any OpenAI-compatible `/v1/chat/completions` endpoint:

- **Thinking off, every way at once.** Every request carries
  `chat_template_kwargs.enable_thinking=false` (oMLX, llama.cpp `--jinja`, vLLM),
  `enable_thinking=false`, `reasoning_effort:"none"` (Ollama's OpenAI endpoint) and
  `think:false`. Servers ignore fields they don't know; if one rejects a field by name with
  HTTP 400/422, that field alone is dropped. The `/no_think` text switch is not relied on
  (Qwen3.5 ignores it).
- **Response format.** Strict `json_schema` first, then `json_object`, then none, stepping
  down only on an error that names the format.
- **No latching on one error.** A request the server rejects because of its *content*
  (a bad character, too long) changes nothing. The shape that works is stored per server
  and model only after a success, in memory and in `chrome.storage.local`, for 24 hours.
- **Reasoning-only replies** (empty content, or only a `<think>` block) are retried once
  with more output room; a second one is reported as `thinking`, with a fix in the popup.
- Errors are `unreachable`, `auth`, `model-missing`, `not-configured`, `timeout`,
  `thinking`, `bad-output` or `http`/`server-error`.

**Test connection** sends four concurrent single-region requests through `judge()`, with
the same shape, schema and deadline as a real scan, including one region with emoji and a
stray surrogate.

## 7. Applying decisions

- A linked picture with an adjacent disclosure can be checked separately when a service
  notice, byline or control shares its wrapper. The caption can cross up to three plain
  layout wrappers and four inert separators. Matching the image and headline to one offer
  permits the page to shorten its paid headline without exposing the ad again. When the
  headline changes to an independent link, Winnow releases the whole card and checks the
  photo again. It measures the unchanged photo with its caption without carrying over the
  original decision or treating a nonstandard rectangle as a standard slot.
- Product cards can share a typography class between their summary and their checkout row.
  A fallback match in the product summary cannot stand in for a missing badge if the
  corresponding row has only the same checkout action. Different text in that row still
  counts as possible catalogue metadata. Price and an action alone cannot authorise a hide.
- The scan checks up to 1,500 candidates for CSS-generated disclosures.
  It can make 128 extra checks on empty elements that share a class with
  a strong generated disclosure in this scan. It reads each computed label
  independently. Class membership cannot supply a disclosure.
- Manual picks distinguish a fixed picture strip from a compact player. A saved rule must
  match the same kind again. A new independent action in a hidden strip or player restores
  the element. A hidden fixed player with a child frame keeps its dimensions, with
  visibility hidden, zero opacity and inert input. This lets the frame initialise
  while a page changes from a video to an interactive question form. A source or
  title change, a new frame or a subsequent child load releases it. For changes
  inside the same document, a short-lived identifier pairs the top page and
  the selected direct child through the extension. The child checks controls
  even when general scanning is off in Manual mode. It can request release
  without sending field values or control text. A newly inserted nested
  frame releases the selected player without inspecting the nested document.
  For the duration of this watch, a bounded walk of 128 elements per second
  discovers open shadow roots, even on hosts that gain a root without a DOM
  mutation. Newly discovered roots join the existing control observer.
  Closed roots are out of reach. For a named action the entire name must
  describe playback to keep it hidden. “Next video” can stay hidden while
  “Next video question” releases the player. An input button without an
  accessible label can release the player without reading its value.
  Unknown playback names may also release it. Icon-only buttons with no
  label can still be missed. Old player rules without a usable media
  fingerprint are skipped. Review and Undo restore previous inline styles.
  A temporarily dimmed article can resemble a blocked page. When the same
  edge strip is present and the page is fading in, the rule gets one more
  check when the animation ends or after 2.6 seconds, whichever comes first.
  The strip stays available during the wait.


- Hiding sets the `data-winnow` attribute. The stylesheet maps `hide` to `display:none`.
  In Automatic, an in-flow region on screen is held after the first user interaction.
  After first contentful paint, a labelled, outbound picture occupying at least
  one third of the viewport width and 15% of its height between paragraphs can
  also retain its space. During one synchronous discovery pass, a paragraph
  first measured below the viewport does not count as visible when another
  card in that batch collapses. No observation carries over to another pass.
  After 1.5 seconds even a narrow picture at least 48 px high can move a
  readable column, including one that fits entirely on screen. Winnow can
  leave a gap there to keep text in place.
  A fixed bar with no independent content can release its frame's space even
  while visible because it sits outside article flow. The ordinary neighbour
  checks still decide whether to group the surrounding bar.
  After first contentful paint, an in-flow frame can also qualify before the reader
  interacts. Chromium may report paint late. Until the timestamp arrives, Winnow
  uses the first rendering opportunity with a document body. On a scrolling page,
  it checks for a visible paragraph, heading or article below a wide banner.
  This lets a share button beside the banner stay in place. This check never widens the hide. It protects
  frames at least 48 pixels tall and labelled, linked pictures at least 15% of the
  viewport height when the placement spans at least a third of the viewport.
  For other in-flow frames during the first 1.5 seconds Winnow estimates the risk of closing one by
  multiplying the fraction of the viewport in the column below the slot's top by
  the slot height divided by the larger viewport dimension. The next block below
  gives the column width, falling back to the slot width in grids and horizontal
  flex layouts or the parent width in normal flow. It preserves space at
  0.09 or above. This estimate does not measure actual layout shift. Later it
  preserves space for visible in-flow frames, with two limited exceptions in
  a two-column grid. Before interaction, at the top
  of the page, a solitary ad in a fixed-width second track may collapse. The
  first track must hold a top-aligned article or main region and no footer or
  other flowing content can follow the grid. The check uses the authored track
  sizing from the computed style map because an intrinsic column can measure
  exactly the same width. The second exception covers a slow initial response
  above links in an idle sidebar. Its only recorded frame request must
  start by first paint and finish within three seconds of it. Winnow allows
  the later of that deadline and 1.1 seconds after delivery for the child
  report. The rail must have neither focus nor hover. The main content must
  fill the row and reach the bottom of the viewport. The rail can occupy
  up to a quarter of the viewport width and the slot up to 40% of its
  height. The rail width fraction times the slot height divided by the larger
  viewport dimension must be at most 0.055. The links below
  the slot can move up within this narrow column. A later insertion, active link
  or short article keeps the space. In-page navigation allows 1.5 seconds
  for the router to settle before that check resumes. The `hold` state uses `visibility:hidden`
  to keep the surrounding text still. A short breadcrumb or timestamp can
  separate a late banner from an article. To find visible reading text, each
  of up to five levels examines at most eight elements at the start of the
  column. A narrow rail can
  precede a reading column. The check follows visible bounds, including
  through an open shadow root. Items beside the placement or below the
  viewport do not establish that closing it will move reading text.
  Before interaction, a top-level placement between the site header and
  the main content can still close under the area limit during initial
  layout. The page must be at the top, the following content must lack
  focus and hover, and the frame must have a single recorded request
  started by first paint and delivered within 1.5 seconds of it. The
  child report has the same 1.1-second allowance after delivery. These
  rules affect spacing only, after an ad verdict.
  A close-fitting plain wrapper with empty spacers
  can lose its paint with the frame. New text or controls release the wrapper.
  A held space
  never closes while it is in view, on a timer or on a scroll (round 9, F18). Once it has left
  the window and the scroll has rested for 200 ms, it closes and the scroll position is
  corrected in the same task (`closeAway`, `closeUnseen`), checked against what is drawn in the
  window; where not everything would stay in place (two columns in view, one of which would
  move) it stays held, out of sight, and is tried again after the next scroll. After a click,
  tap, Enter or Back that changes the page within the page, held spaces close and the new page
  starts like a fresh one; an address that changes while the reader scrolls changes nothing.
  Collapses of regions out of view are written together after 300 ms; if the page scrolls first, the batch is
  written at the next frame, and a region that has reached the viewport by then is held
  instead (round 7). After a manual
  "Hide ads" they collapse at once (after the pointer is released, so nothing moves under a
  click).
- If page CSS overrides the rule, Winnow falls back to inline `!important` styles, which it
  records so they can be removed. A region counts as hidden while its computed style hides
  it, even if the page removed the `data-winnow` marker. Only one the page made visible again
  is reported as undone by the page.
- **List merge.** When every item of a widget list is a hidden ad, the whole widget is
  hidden as one region. The merge climbs up to three levels that add a little (a heading of
  at most 160 characters, a slider's arrows and dots); wrappers holding only the box below them
  don't count against the three (at most eight levels in all), and protection
  (`protectedReason`) still applies at every level. A slider showing one labelled tile at a
  time (its other tiles scrolled away or stacked transparent, each carrying the same
  disclosure word) is decided by its shown tile (round 7). Items the page already hid count
  as items of the list though they have no height now: answers arrive in time-sliced
  batches, and a widget whose items were answered in two batches was otherwise counted once
  on one load and item by item on the next (round 8, N10).
- **Emptied groups** (round 7). When every item of a small group is hidden, the wrapper
  that is left holding only its heading goes too (`data-winnow-group`): an ancestor, up to
  five levels, of at most 160 px with no more than 80 characters of visible text, no shown
  media or form over 900 px² and at most one shown link (never `body`, `main`, `article`,
  `header`, `footer` or `nav`). Only the outermost such wrapper is marked. It is recomputed
  after every hide, collapse, reveal and undo, so the heading comes back with its items.
- **Reveal** shows every hidden region with an outline and *Not an ad* / *Hide again*. Its
  tag says *Ad · 95%*, *Empty ad slot* or *Hidden by you*. No tag is drawn for a region
  that something else on the page covers (five points are sampled with
  `elementsFromPoint`), nor where it would sit on an open page dialog (`dialog[open]`,
  `role=dialog`/`alertdialog`, `aria-modal`).
- **Notices.** The shortcut and result notice is a `popover="manual"` element, so it sits in
  the top layer above any site header. It shows at once and stays at least 3 s (4 s for the
  result). A new saved hide normally offers Undo for 8 seconds after confirmation.
  The pending check has a 15-second limit. Escape closes the notice. The button takes
  focus only after a keyboard action. Undo tries to restore the previous focus.
  On opening and resizing, the notice compares corners for overlap with controls.
  It samples six points in apparently clear corners to catch buttons beyond the scan
  limit or inside open shadow roots. If focus moves underneath, it checks again and
  prioritises the focused control. Small controls can fall between samples, and
  some layouts leave no clear corner.
- **Winnow's own nodes** (overlay, picker, notices) are `dir="ltr" lang="en"` hosts
  excluded from printing. The picker uses a closed shadow root. The review overlay
  and notices use open shadow roots.
- **Empty ad slots** (`content/emptySlot.ts`). A hidden region counts as an empty slot when,
  apart from its disclosure caption, it shows nothing: once the label and generic caption
  words ("Advertisement", "Scroll to continue"…) are removed, fewer than 3 letters or digits
  remain; it has no image or media element and no CSS background image; and every frame in it
  is blank (no `src`, or a readable same-origin frame with nothing in it; a frame from another
  origin always counts as content). The popup reports them apart ("3 ads hidden · 2 empty ad
  slots"); the badge shows the total.
- **Highlight only** outlines would-hide regions with the confidence and PERMIT reason, and
  model-"ad" regions Winnow kept with the FORBID reason.
- **Dynamic pages.** A `MutationObserver` collects added subtrees and scans them; a recycled
  node whose content signature changed is forgotten and discovered again, so its label (or
  the lack of one) comes from the new content (round 7). A region already tracked without a
  label that is found again with its own disclosure label is upgraded and judged again. History API and `popstate`
  changes count as SPA navigations: answers on their way are dropped, and what the early pass
  hid without an answer yet is asked again. What is hidden is always counted and can always be
  shown, with or without its answer; markers that come back on nodes Winnow does not track (a
  router that keeps a view's HTML) are removed and the nodes scanned afresh (round 9, F5).
  Every open shadow root met is observed too, and a component that has drawn nothing yet is
  looked at again for up to 25 s (F12). A card whose label is drawn by one component and whose
  picture and link by another is found through the hosts (`composed.ts`).
- **Review counts.** The badge counts all marked units. During review the popup reports
  how many are being shown temporarily and how many remain hidden, across frames.
  Hiding one again updates that split without creating a permanent rule.
- **Corrections** (`shared/userRules.ts`). "Not an ad" stores a rule for the site (the
  registrable domain): the region's content signature, plus its structural shape and path.
  The same content anywhere on the site, or the same slot with new content, is then kept
  without asking a model. When matching corrections, the same path, tag, name tokens
  and frame host survive changes in width or height, including grid reflow when
  neighbouring ads close. Saved hides retain their size checks. Content alone matches only when the region has real text, because
  empty ad frames from one host all share a signature. "Hide this" (the picker) stores the
  shape and a short structural path and hides matching elements on later visits, in either
  mode: in manual mode they are applied as soon as the page loads, without waiting for *Hide
  ads* (the user asked for exactly those elements to go; nothing is sent to a model, and a
  pick starts no scan, round 8, N4). A `MutationObserver` (`watchRules`) checks for
  redraws. Ordinary containers wait for parsing before the size check. If a matching
  container grows to fill the page, Winnow releases it. A rule for a pop-up or part
  of one requires a pop-up on this visit as well. The settings broadcast updates
  other open tabs on the site (N7). *Never run on* turns the rules off.
  The keyboard picker starts on the block at the centre of the screen. →/← move
  between blocks, staying inside an active modal while it remains open. ↑/↓ (or the bar's Bigger and
  Smaller buttons) widen or narrow, Tab moves between the bar's buttons, Enter hides and Esc
  cancels. While it is open, a transparent `popover` layer in the top layer covers the window
  (round 8, decision 1, N2), and capture listeners on `window`, registered at document start
  before any script of the page, stop every pointer, mouse, touch, click and key event and
  drive the picker (round 9, F4), so a page that listens in the capture phase hears nothing
  either. The target is `elementsFromPoint` under the pointer, skipping Winnow's own nodes and
  entering open shadow roots (F11); a frame is one block, and over a closed shadow root the bar
  says that Winnow cannot pick inside that part of the page. The wheel is passed to the scrollable
  element under the pointer (or the window). A click acts on what is under the pointer; the
  page background is not pickable, nor the gap between look-alike items of a list or grid
  (N6; Bigger still reaches the list), and a block over half the window's area (or half the
  page's height at over half its width) is refused unless it is a pop-up. With a site's modal
  `<dialog>` open the layer and bar live inside it (outside is inert). **Pop-ups**
  (`popupUnit.ts`, N1, N5): the box, its backdrop (a fixed layer over the window holding
  little text and no main content) and the page's scroll lock are one unit. Picking the box
  hides the backdrops, closes modal dialogs and unlocks scrolling. The checks in `usable.ts` and `popupHide.ts`
  examine the hit targets and visual layers over the page, motion of the text after a small
  reversible scroll, focusable controls, and delayed changes. A fixed standalone box may
  keep its dimensions with opacity zero and `inert`. The checks run again after the first
  frames and around 500 and 2,000 ms. After the first successful check the reader can
  already undo the hide. The notice keeps its checking message until all scheduled checks
  pass, then changes the text without replacing the button or moving keyboard focus.
  A failed check rolls back Winnow's changes. A saved
  rule that fails is reported once with Remove rule (`toldRules`). Some scripts only block
  real actions. A click intercepted before it reaches a button may still succeed
  through a page-level handler. Winnow watches the control and its surrounding
  group for up to 2.05 seconds on buttons and 1.4 seconds on links.
  A lasting change or a brief visible confirmation can suppress unnecessary
  advice. A temporary spinner, stock count or busy state alone cannot confirm
  success. If the result is unclear, the reader can bring the pop-up back.
  If an intercepted activation has no observable response, Winnow can restore
  the pop-up automatically. A late reply remains possible in either case.
  Single cancelled edits can also offer recovery. When an interrupted action restores a
  prompt, keep native focus within it or focus the restored container. This gives the
  keyboard a route to the site's own dismissal control. No action is replayed.
  A link with `href="#"` can also act as a button. If the click reaches it
  uncancelled and its own handler cancels navigation, Winnow gives it the
  same chance to respond. Winnow never replays the click. The same check applies
  to a new pick and to later visits after the usual Undo notices have ended.
  Passive listeners check for a cancelled navigation key, lost focus,
  blocked scroll or an intercepted action after the user interacts. They never
  generate wheel or touch input, enable controls or write text to test a field. These
  checks cannot guarantee that all of a site's controls still work. A rule covering most
  of the page is skipped on load. Rules expire
  after 180 days, are capped at 1,000, and are listed in Settings → Your corrections. Each is
  also written to the label log as a user label, if the log is on.
- **Updates.** A new content script (after an extension update) tells the old one to retire,
  which removes its attributes and overlay.

## 8. Performance (measured)

`npm run perf` loads generated heavy pages with the extension, presses Hide ads and scrolls
through. Long tasks are main-thread tasks over 50 ms; a frame gap is over 50 ms between
animation frames. `--backend builtin` (default) uses the shipped model, and `--backend
server` uses a mock server (300 ms a request). `--dist .build-base` runs an older build for
comparison. Headless Chromium on an Apple Silicon Mac. Built-in figures are from three runs.

| Page | Elements | Built-in: first hide | Built-in: long tasks / frame gaps | Server (before, round 2 build): first hide | Server (before): frame gaps |
|---|---|---|---|---|---|
| Feed, 2,000 posts (200 sponsored) | 22,509 | 123–126 ms (200 hidden) | 0 / 0 | 418 ms | 1 (67 ms) |
| Link farm, 3,000 "Sponsored" sections | 21,008 | 168–171 ms (354–368 of 400 hidden) | 0 / 0–1 (67–83 ms) | 457 ms | 1 (83 ms) |
| List, 20,000 rows | 40,009 | — (0 regions) | 1 (56–58 ms, also without Winnow) / 0 | — | 2 (83 ms) |
| Article, 3,000 sections, 60 ad slots | 12,188 | 1,145–1,158 ms (59 hidden) | 0 / 0 | 418 ms (60 hidden) | 1 (67 ms) |

The content script's pump now yields every 8 ms (`PUMP_SLICE_MS`). With it, the feed page shows no gap
over 50 ms. The link farm still shows one gap of 67–83 ms in some runs.

On the article page the built-in model hides one slot fewer than the server, and its first
hide comes at about 1.15 s. The slots are empty frames from a host that doesn't resolve. The
likely explanation is that the model scores the first of them as unsure, so the first hide
is the next slot, 50 sections further down; this hasn't been confirmed. On real pages the
audit's first hides were mostly 20–50 ms after the scan started (`npm run audit`).

## 9. Testing and evaluation

- **Unit tests** (`npm test`): patterns and the PSL, labels, validation, descriptors, the
  policy, the scheduler, and the server backend against a fake server (thinking-off fields,
  surrogate errors, step-down and persistence).
- **End-to-end tests** (`npm run e2e`): the built extension in Playwright's Chromium,
  against the fixture sites and a mock model server. `thirdparty.spec.ts` runs the
  independent reviewer's pages with a deliberately **credulous** mock (it calls anything
  with a label line or an other-site frame an ad), so it tests that the code-side policy
  alone prevents the wrong hides.
- **Eval** (`npm run eval`): the real extension against a real model server at the shipping
  request deadline. Fixtures mark ground truth with `data-gt="ad"` / `data-gt="neg"`; the
  extension never reads these. Two sets are reported separately: the developer's own
  fixtures, and the third-party set (`fixtures/thirdparty/`). Neither is held out any more:
  the third-party pages were written independently but are now known and used as a
  regression set. Expect both to overstate real-world accuracy; the audit is the real check.
- **Audit** (`npm run audit`): real pages, highlight-only, with a crop of every would-hide
  region for a person to inspect. `--backend builtin|server|hybrid` (default builtin).
- **Held-out real sites** (`npm run eval -- --set heldout`, or
  `training/eval/heldout.mjs`): regions from 52 sites the built-in model never saw (all its
  Italian and Japanese sites among them), scored against the teacher's labels, by language
  and by kind, for the built-in model, a server model and the hybrid.
- **Parity** (`training/train/parity.mjs`): the TypeScript scorer must reproduce LightGBM's
  probabilities for every training row (max |Δp| < 1e-4, no verdict flips).

### Recommendation rows and review counts

A skin can put each thumbnail in CSS and link it to the same story as the headline. When a non-frame group has multiple local links and multiple outside links, F9 keeps that group before any strong placement decision. Individually labelled cards can still be judged. F9 also keeps unlabelled panels with at least three pictures, at least three links all going to the same outside host and at least 90 characters. The latter is deliberately conservative about news roundups.

After a neighbouring card goes, the last visible label can appear to belong to the entire row. A direct child with its own leading disclosure and destination can retain its own boundary beside a hidden sibling of the same type and disclosure. A separate external information symbol is considered part of a linked picture only with an adjacent disclosure, a plain matching headline at the same destination and no independent accessible name or control attributes. A local link, named action or different headline destination is kept separate.

Review counts use rendered visibility, including offscreen items. Site-filtered cards do not count as shown. While the picker is inactive, search and combo boxes retain Escape even with an Undo notice open.
