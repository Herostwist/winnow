# Changelog

The release notes come first, in plain words. The development log below them lists every
change in detail, with the review items it answers.

## Release notes

### Winnow 0.2.0

**Initial release candidate for desktop Chromium browsers.** Some ads can appear
before Winnow hides them. The page may keep an empty space to avoid moving
the text you are reading. If a site stops working, pause Winnow on that site
and reload the page.

**What's new**

- **Built-in model.** Winnow can classify adverts offline. It keeps page data in your
  browser when you use the built-in model. The sites you visit can still load ads and trackers.
- **Automatic by default.** Winnow checks pages it can access as they load. It can hide a
  clearly labelled advert as it arrives, often before it is drawn. Some adverts appear
  briefly or stay visible.
  Choose Manual on the welcome page or in Settings to scan on demand. Saved hides
  and sites on *Always run on* still apply.
- **Disclosure checks.** Winnow looks at the surrounding page to help distinguish ad
  labels from ordinary text, product details and sponsorship status. It can still hide
  something you want to keep.
- **Correct mistakes.** *Show hidden items* → *Not an ad* puts something back and
  remembers it for that site. *Hide something Winnow missed* hides an advert it did not
  catch. Both are listed in Settings → Your corrections, where you can remove them.
- **Clearer Settings.** The site lists tell you when a site moves from one list to the other,
  when it is already there, and when an entry is not a website. `*` (every site) asks before
  it is saved. Names such as münchen.de are shown as you typed them.
- **Welcome page** shows how to pin Winnow in your browser first.
- **Hide something Winnow missed.** Check the outline before clicking. Use *Bigger*
  and *Smaller* (or ↑ and ↓) to change the selection. For a simple pop-up, Winnow
  can hide the whole box and its backdrop. It checks that you can reach the page beneath it.
  If it can't show that, it puts everything back. It can also restore the pop-up
  later if typing, scrolling or clicking appears blocked.
  After a click, check whether the action worked before trying it again.
- **A way back from a hidden pop-up.** When a pop-up you hid is hidden again on a later visit,
  Winnow's popup says so at the top, with *Show it again* and *Remove rule*. On the first three
  such visits a notice on the page says it too, with *Undo*.
- **Undo is one key away.** After a hide made with the keyboard, or *Not an ad*, the notice's
  Undo has the keyboard focus. The notice closes after 8 seconds or with Esc; after Undo,
  focus goes back to where it was before.
- **Plain labels.** *Show hidden items* and highlight-only mode say why in words
  ("Ad: labelled “Sponsored”", "Not sure, left visible"), and their buttons stay inside the
  window and off the page's headings and menus.
- **Less page movement.** When an advert appears while you read, Winnow can reserve
  its space until you scroll past. Some pages still shift as they load.
- **Page counts.** The badge includes empty ad slots. During review the popup
  distinguishes items shown for review from items still hidden. Counts can vary
  as the site loads different content.
- **A slow model server can be stopped.** With a model server, *Stop* ends a scan, and a
  server that does not answer is reported after one time-out instead of several.
- **Failed saves say so.** If the browser's storage for Winnow is full, a hide, a mode
  change or a site rule says it was not saved instead of claiming it was.

**Before you update**

- Winnow now has a fixed identity (extension id `gofhddekmpdgflakndkbebffoohlkhph`), the same
  whichever folder it is loaded from. Updating in place, moving the folder, or loading the
  new version from another folder all keep one Winnow card and your settings.
- Only if you ran a test copy from before 0.2.0 (one without the fixed identity): load the
  folder again with *Load unpacked*; your earlier settings do not carry over. If you replace the
  files of such a copy and then restart the browser, Winnow disappears from the extensions page
  without a message and stops running. If you press its reload arrow instead, a second card
  appears with the fixed identity and the old card stays in the list, switched off: remove
  the old card. Either way the new one starts with fresh settings and opens the welcome page,
  where Automatic is already selected. Loading the new version from a different folder gives
  two cards in the same way.
- To update: open your Winnow folder, delete the files inside, drag in the files from the new
  download, then press the reload arrow on Winnow's card in the extensions page. INSTALL.txt
  in the zip has the full steps.

**Known limits**

- Winnow hides adverts after they appear; it does not block requests, so keep your
  browser's tracking protection on.
- It misses some adverts, mostly unlabelled image banners, text-link blocks and advert frames
  with no label, caption or slot name around them. When Winnow was unsure about something, the
  popup says so and points to *Hide something Winnow missed*.
- Some pop-ups can't be hidden: when the site stops scrolling with a script, when the dimming is
  drawn by the page itself, or when a second pop-up is open. Winnow then leaves the pop-up and
  says to use the site's own close button.
- A site can still block an action after its pop-up disappears. If the page stops responding,
  open Winnow and choose *Show it again*. Close the pop-up on the site and check whether
  your action went through before trying again.
- If a lesson or form replaces a player you hid, Winnow may show the player area again.
  Some players keep the new controls private. If you can't see a requested exercise,
  open Winnow and remove the rule for the player.
- In Automatic mode an advert can show for a moment while the page loads, before it is hidden:
  one without its own label often, one with a label sometimes.
- Arc: the extensions page address and pinning have not yet been checked; the guides say so.
  In Dia 1.59 `dia://extensions` and `dia://extensions/shortcuts` work.

## Development log

### Release candidate work, 14 December 2026

- Kept catalogue entries available when filters or layout wrappers separate a product
  grid from its description. Extended checks for exercises inside a reused video player.
- Checked keyboard access on return visits and allowed room for the recovery notice
  between fixed toolbars on narrow screens.
- Preserved reading position below late banners in more article layouts.
- Checked the unpacked files again against the archive after automated browser tests.

### Release candidate work, 13 December 2026

- Checked pop-up recovery again after input, preserved unrelated layers and added progress feedback.
- Kept the original geometry of a sponsored clip when checking a hidden product card.
- Extended the pre-paint scan on pages with few labels and checked narrow sidebars on the first scroll past a gap.
- Added checks for small site controls, labelled pictures and late additions to hidden boxes.
- Opening Welcome with the built-in model selected no longer asks a previously configured server for models.


All notable changes to Winnow are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased] - 0.2.0

### Round 10, interface (fourth interim review, `reviews/fable-interim7d/report.md`)

- **Pop-ups are hidden only when the page can be shown to work** (G1, G3, G6, G8, F19): what the
  reader has in view must be on top, reachable, sharp and undimmed, and a real scroll must move
  it; checked at once, after two frames, 0.5 s and 2 s. What the pop-up did to the page is put
  right first, reversibly. Anything that cannot be shown to work is refused and put back.
- **A way out that needs no check**: the toolbar popup names a pop-up rule at work on the page,
  with *Show it again* and *Remove rule*; a notice on the page on the first three visits.
- **The outline is the promise** (G2): a whole pop-up is outlined and named before the click; a
  part picked hides that part only and saves a rule for it.
- **Keys** (G7, G9): a site's focus trap gets no letters while the picker is open; the Esc that
  closes the picker or the notice reaches neither the page nor a frame.
- **Counts** (G5): adverts drawn by web components are not "empty ad slots"; a look at parts a
  page adds later is not shown as a scan.
- **Held spaces in a side column** can close while scrolling past them (G10). The welcome
  page opens once (G12). An open tab whose extension went away keeps its hides (G14). Merging a
  block and hiding its parts together reduces flicker (G15).

### Round 10, detection and speed (numbers in `reviews/dev-round7.md`, section 12)

- **Adverts that flickered for ever.** In a feed that keeps changing, hidden adverts were shown and
  hidden again every second or two, in every build since r7w at least. A change inside a hidden advert is now compared
  with the advert as it looks when shown, and a box the page has emptied stays hidden until something
  new is put in it.
- **A list of adverts left in view.** When one advert in an all-advert list set its own display style,
  the whole list could stay visible.
- **Wrong hides fixed.** A frame whose longer title only contains an advert word ("… Christmas TV
  Ad", a charity's own video) is no longer taken for an advert slot; the word has to stand alone
  (F5). Blank map tiles are never hidden (F21). A box labelled "Advertisement" around a frame that is
  not of an advert's size waits, 3 seconds at most, for what the frame says it shows (F17).
- **More labelled adverts.** Paid cards in a shop's list of products, boxes that hold only their own
  advert word (L6), and the parts of one paid card drawn as several rows.
- **Logo rows stay.** A row of partner, customer or sponsor logos without an advert label is never
  hidden (F20).
- **Sooner.** The early scan can hide labelled adverts before the first paint on a complete page, with
  unlabelled frames about a second sooner; less script time on pages with nothing to hide.
- **Late content.** A labelled box hidden while the page is still arriving is shown again if the
  site's own stories turn out to be in it.
- **Mixed boxes.** Winnow looks for site controls, stories and links near an advert and
  tries to hide just the placement. A source line can identify the site's own stories in a
  paid-links widget. When links are indistinguishable, some paid cards may stay.

### Round 9 (third interim review, `reviews/fable-interim7c/report.md`)

- **Pop-ups are judged by the result** (F1, F2, F6, F7, F14): after a pick or a saved rule, no
  layer may still cover the window and take clicks and the page must really scroll; missing
  parts are looked for, and otherwise everything is undone. Each rule is reported once.
- **The picker hears events first** (F4, F11, F13, F15): nothing reaches a page that listens in
  the capture phase; taps pick; site popovers stay open; open shadow roots are entered, closed
  ones are named.
- **Early pass** (F3, F10): looks at what is there as soon as there is a body, and does nothing
  on a page with no label word.
- **Held spaces** (F18) close out of view only, with the scroll position corrected, and not at
  all while in view; a new page inside the page starts without them.
- **Counts** (F5) match what is hidden after quick in-page navigations, and markers brought back
  by a site's own page cache are removed.
- **Detection**: a unit with its own explicit label over an off-site link is judged alike
  however many there are (F9); content drawn later inside nested open shadow roots is found,
  also a card drawn by several components (F12).
- **Popup and Settings**: names are cut only when two lines are not enough (F20); the model
  server is not asked for its models before it is chosen (F23); one message at a time under the
  site lists, and names as typed in the address tester (F25); "unsure" points to *Hide
  something Winnow missed*; one name, *Scan again*, for scanning again (F22).

### Round 7 (in progress; numbers in `reviews/dev-round7.md`)

- Interim review 7 (H5): the manifest carries a fixed public key, so the extension id
  (`gofhddekmpdgflakndkbebffoohlkhph`) and its storage are the same from any folder. Only the
  public key exists; no private key was kept. INSTALL.txt and the README give Finder update
  steps (replace the files inside the Winnow folder, then reload). What happens to a copy from
  before the key (reload in place, a second folder, a restart) is in `reviews/dev-round7.md`
  section 8.10; it concerns only test copies, since 0.2.0 is the first public version.
- Interim review 7 (M8, M9, M11, L3–L6, L10, L11): pinning steps in README and INSTALL.txt match
  the welcome page, with Arc's and Dia's unchecked steps marked; the corrections list stacks
  below 500 px; the site-rule editor asks before `*`, says when an entry moves lists, is
  already there or is not a web address, takes a pasted list, shows Unicode names and notes
  that `com` covers every .com site; model descriptions are no longer bold; Manual comes
  before Automatic everywhere; the welcome page says Winnow is already running; Settings →
  Advanced is in plain words and shows the server-only fields only with a server; corrections
  keep 80 characters of text, as PRIVACY says; the README puts Install and Using it first.
- Frame self-reports, traced end to end. Three faults are fixed: a child frame's report was
  wiped when its page said hello late; a report that arrived while its region was with the
  model was lost; and ad-sized frames asked for reports they never use. Child frames now do
  nothing on "Never run on" pages beyond one empty check, and go silent, with no listener, after
  their last report. The trained frame model ships (rule L4): it hides a frame on its own settled
  report when it is near certain, which leaves many unlabelled advert frames visible.
- The toolbar count and tooltip clear when the tab commits to the next page.
- Settings: site-rule notes clear when a list changes; an entry with no site in it says what a
  valid one looks like; the section navigation wraps (legible from 320 px and at 400% zoom).
- Wording: what Winnow keeps between visits, where page descriptions go, and where the popup's
  actions are, made accurate across the popup, Settings, welcome page and README.
- Empty ad slots are counted correctly beside an already-hidden slot; reveal chips have unique
  names.
- Fixed: on a fast scroll, a decided advert could show for a moment before its hide was written; a scroll rescan that came while another ran was dropped; on a long feed, the last advert could stay unfound.
- On a long feed past the tracking budget, the scroll rescan looks further ahead the faster you scroll and the slower the machine scans, so adverts are found before they reach the screen.
- Tried and left out: a small on-device text reader (27 MB) that decides labels the first model sets aside. On the ad-free test pages it hid headlines in search results that highlight the query word "sponsored", so it does not ship. Its code is kept, is inactive without a model file, and adds no permission. Five search-results pages of that kind are now permanent tests (`tests/e2e/searchmarks.spec.ts`).
- Fixed: a recycled feed tile whose label line is refilled is rediscovered, not judged with its old label.
- Fixed: when a page strips Winnow's marker but the advert stays invisible, it is counted as hidden.
- A one-at-a-time recommendation reel (stacked tiles, one shown) and a grid nested in wrapper boxes now go whole.
- Welcome page: your browser's pinning steps come first (Chrome, Edge, Brave and Arc are
  told apart from what the browser reports; Dia shows alongside Chrome on a Mac, since it
  reports Chrome's brands). The other browsers sit under **Using a different browser?**.
- Manual mode is described the same way everywhere: click Winnow's toolbar button, then
  **Hide ads on this page** (or press ⌥⇧W).
- When every item in a small group is hidden, the group's heading and wrapper go too, and
  come back when you reveal an item.
- Reveal chips are not drawn for items covered by something else on the page, nor over the
  page's own dialogs.
- The shortcut notice shows at once, stays at least 3 seconds (4 s for the result), and sits
  in the top layer, so a site's fixed header cannot cover it.
- A label found after its unit was first seen is no longer lost; large pages' first quick
  pass no longer queues off-screen list cards without their labels.
- A card's kicker link whose text is just "Sponsored" counts as a disclosure, not a link.
- Elements laid out with `display: contents` are measured by their children's boxes.
- An adjective label ("Sponsored") at the foot of a unit counts only when an ad slot or
  large media sits above it.

### Detection (round 6): a learned label gate, fewer wrong hides, less recall

- Every disclosure label now passes a label gate, a LightGBM model of 300 trees over 88
  features of the label, its unit and its placement. It ships as JSON, so the content script
  grows by about 170 KB. A label scoring below 0.981 is dropped.
  - Positives: ad units a local vision model labelled on real ad sites.
  - Negatives: every ad word on 3,290 ad-free pages in 28 languages, plus the teacher's
    "not an ad" units.
  - An ad frame and off-site links are features, not bypasses. Page-level counts are not
    used.
- Fixed guards on top of the gate:
  - a word repeated as a value across fields;
  - a heading word over prose;
  - "ad" as a native word (tr, hu, az, la, sq);
  - إعلان, اعلان and "annonce" outside an ad-slot shape;
  - a chip in a row of filter or tag chips.
- The ad-free test split (1,669 pages) has 0 hides, down from 59 wrong hides with the round-5
  code. The checker's round-5 pages (`fixtures/thirdparty4/`) have 0 wrong hides, down from
  55.
- Recall dropped. Labelled units hidden whole fell from 56% to 36% on unseen pool sites;
  the fresh list, run once, is at 62%. Fourteen older e2e tests built on synthetic labels
  now fail on recall; they are kept as they are (see `reviews/dev-round6.md`).
- A unit stops growing at a neighbour that links to a new destination with real content.
- Ad class names no longer match words such as category, tag, chart or song, nor size
  names on table rows.
- "Advertisement" and "Anzeige" are strong labels only when they stand alone ("Anzeige
  erstatten" is not a label).
- A test fixture's ground-truth attributes (`data-gt`, `data-name`) no longer count as
  markup that declares an ad.
- Iframe video players are treated like page players: only an ad bar over them may go.
- A page that keeps undoing hides is backed off, and the popup says so.
- `scripts/perf.mjs` reports Automatic first hide from navigation and from the load event,
  separately from Manual. It also reports CLS, and continues past a page that never settles.

### Detection (round 5): an ad word is a label only where it marks a placement

- A disclosure word counts as a label only with evidence that it marks a placement: an ad
  frame, a slot the page names as one, markup that declares an ad, links that mostly leave
  the site, or the one item of a repeated list that carries the word. The same word as
  content is left alone: in running text (Chinese and Japanese weighted by characters), a
  table, a definition or code, a heading or section title (including one whose `id` repeats
  it), a title over a long text, a form control, a link's name or the end of a link's title,
  a phrase that runs on ("Sponsored Research: …", "Promoted -- Stoke City, …"), a user's rank,
  initials in an avatar, a player's own controls, or "Sponsored by:" over a wall of three or
  more sponsors' logos.
- A label inside an ad slot belongs to the slot: a unit holding links to two or more of the
  site's own stories is shrunk to the slot or dropped, and a story item with the page's own
  named ad slot beside its one story loses only the slot.
- A recycled feed node whose label line is refilled in place is judged on its new text.
- A page that undoes a hide is noticed (the hide is re-applied up to five times, then given
  up and not counted); an element named like Winnow's own overlay no longer hides an ad.
- Kept regions far from the reader give their place in the live budget back, and scrolling
  rescans when the budget is full: on a 5,000-post static feed every sponsored post is hidden.
- First hide about 25 ms after the load event (scan starts at DOMContentLoaded); hides of
  regions out of view are batched, and the label-unit checks are memoised.
- Negative controls: 54 offline content pages (`fixtures/controls/`) and reviewer 3's pages
  (`fixtures/thirdparty3/`) must lose nothing (e2e), and `npm run control` lists every hide
  on the real-page lists in `audit/control-*.txt` for hand checking.

### Changed (round 5)

- "Hide this" shows a message with Undo for 8 seconds; a rail goes with its heading.
- *Show hidden items* chips sit above their item, are named after it and have 24 px buttons.
- The picker's instruction bar moves to the top when the block is near the bottom.
- No "0" on the badge when nothing was hidden.
- Site patterns with a path say that the path is dropped.
- The settings page and onboarding no longer overflow at narrow widths (320 / 300 px).

### Detection (round 4)

- A visible "Sponsored", "Anzeige" or "Sponsorisé" label now hides the whole thing it labels:
  the product card, the search ad with its sitelinks, the story teaser or the carousel under
  a "Sponsored" header, not just the label's line. The unit is found from the page's
  structure (look-alike repeated items, the label heading a block), with no site names
  (`content/units.ts`). Shop result items up to 22 levels above the label are found
  (Amazon's are 17).
- A label in one card of a row condemns only that card: a row of the site's own story cards
  with one sponsored card loses the card, never the row. A block with three or more of the
  site's own stories (or four or more stories, some of them its own, as on a portal mixing a
  sister site's) stays unless the label heads it, and an invisible label (an
  `aria-label` on a 1×1 frame) owns nothing (rule F14).
- A label never takes a larger block with it: a tile with an "Advertisement" caption in the
  site's podcast shelf, a slot at the top of a story widget, a sponsored tile beside the
  site's newsletter promos, an ad slot after a game write-up or a reader's comment. Each
  case came from the round-4 audit or held-out sites and has a fixture
  (`fixtures/regress4/units.html`).
- "Sponsored" or "Promoted" before another word is a disclosure only with "by …" or a word
  for what is paid ("links", "products", "stories"…): "Sponsored expeditions", a Wikipedia
  section title, is not. An `aria-label` or `title` naming a heading or section is strong
  only when it is a bare disclosure.
- Sponsored product rows whose title, rating and price are all links are no longer
  protected as a "link list"; search forms no longer stop the climb to a result card.
- Thin bars (30 px or more tall, 300 px or more wide), such as a sticky "Sponsored" footer,
  are now considered.
- More disclosure words: Polish ("Materiał partnera", "Artykuł partnera", "Treść
  zewnętrzna"), Swedish ("Sponsrat", "Betalt samarbete") and "Sponsor content".
- First hide on a labelled page is down from about 1.15 s to about 0.15 s.
- Retrained on 192 sites (52 new: 20 shops, 5 search engines, 14 publishers, 12 Polish),
  split by brand, with the labelled-final list's brands never crawled. The model no longer
  sees ad-network host names or class 4-grams (an ablation showed no cost). A region without
  a strong disclosure label needs p ≥ 0.998 (`adAtNoLabel`); with one, p ≥ 0.951.
- Accuracy: see README "How well it does" and docs/TRAINING.md (labelled-unit recall on
  the untouched final list, held-out precision/recall with by-site intervals).
- The crawler drops a site that hangs for 5 minutes; `scripts/build.mjs` works from any
  directory.

### Added

- The popup counts empty ad slots (an "Advertisement" caption over an empty box) apart from
  real adverts: "3 ads hidden · 2 empty ad slots". With *Show hidden items*, each outline is
  tagged *Ad*, *Empty ad slot* or *Hidden by you*. The badge still shows the total.
- *Hide something Winnow missed* works from the keyboard alone: it starts on the block in the
  middle of the screen, Tab / → and Shift+Tab / ← move between blocks, ↑/↓ widen or narrow,
  Enter hides and Esc cancels. The hint bar says so.
- Release builds: `npm run package` also writes `release/INSTALL.txt` (install steps for
  people without Node) and puts `LICENSE` and `INSTALL.txt` inside the zip.
- GitHub Actions: CI (typecheck, unit and e2e tests on every push and pull request) and a
  release workflow that builds, tests and publishes the zip for a `v*` tag.

### Changed

- "Hide this" rules now apply on every visit, in manual mode too, as soon as the page loads
  and without pressing *Hide ads*. Only *Never run on* turns them off.
- The welcome page describes what Winnow does honestly: it removes what it is sure of,
  leaves unsure regions visible, can miss some ads (especially unlabelled banners), and you
  can hide the rest with *Hide something Winnow missed*.
- The settings page uses the width of a wide window.
- Reproducible builds: the build id is a hash of the sources instead of the time, and zip
  entries are sorted with fixed timestamps, so the same sources give a byte-identical zip.
- README: install instructions for people with no developer tools (download from the
  Releases page, unzip, load unpacked), plus installing from a zip you have and building it
  yourself.

### Fixed

- The popup no longer shows the previous page's count, host and site controls after the same
  tab moves to a page Winnow can't run on (`chrome://` pages, the new-tab page, web stores,
  PDFs, `file:` pages without access). It says "Not available on this page", and the badge
  is cleared. A PDF served over HTTP no longer says "No ads found".
- The server confidence slider in Settings keeps values set with the keyboard (arrow keys,
  Home/End) after a reload.
- In *Show hidden items*, the tag on a narrow region wraps instead of being cut to "Hidd…".
- Screen readers hear the popup's status when it changes, not on every progress tick of a
  slow scan.
- Wording: the settings page no longer says page descriptions never leave the computer
  whichever model is used (a model server receives them), and the privacy and training
  documents describe precisely which regions a model sees and how a filter list was (and
  was not) used.

## [0.1.0] - not published

First version, shared only as review builds (never released).

### Added

- Hides adverts in Chromium browsers (120+) without filter lists: generic page structure
  finds candidate regions, a code policy rules out what must never be hidden, and a small
  tree model built into the extension decides which of the rest are ads. No setup, no server,
  no network requests.
- Optional local model server (any OpenAI-compatible server: oMLX, LM Studio, Ollama,
  llama.cpp) with a connection test that diagnoses common problems.
- Automatic and manual modes, a keyboard shortcut, and per-site *Always run on* / *Never run
  on* rules with a live pattern tester.
- *Show hidden items* with *Not an ad* / *Hide again*, remembered per site; *Hide something
  Winnow missed*; *Highlight only* mode that shows the reason for each decision.
- Opt-in local label log with JSONL export.
