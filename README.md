# Winnow

**A privacy-first ad blocker for Chromium browsers, powered by on-device machine learning.**

[Releases](https://github.com/Herostwist/winnow/releases) · [Privacy](docs/PRIVACY.md) · [Report an issue](https://github.com/Herostwist/winnow/issues)

Winnow hides adverts in Chromium browsers **without filter lists**. It has no lists of ad
networks, hosts, IPs or selectors. Its own code picks out parts of the page that *could* be ads,
and a small model **built into the extension** helps decide which ones to hide. It runs
offline without a server. With the built-in model, Winnow keeps page data in your browser.
If you run a local language model
(oMLX, LM Studio, Ollama, llama.cpp), Winnow can also ask it, but you don't need one.

> **Cosmetic blocking only.** Winnow hides parts of a page as it loads. Ads and trackers
> can still make network requests and run even when you never see an ad. If that
> matters to you, use it alongside your browser's tracking protection.

Designed for desktop browsers based on Chromium 120 or later.
It was built and tested on macOS with Apple Silicon.

**Contents:** [Install](#install) · [Updating](#updating) · [Using it](#using-it) ·
[Permissions](#permissions-and-why) · [Privacy](#privacy) ·
[What counts as an advert](#what-counts-as-an-advert) · [The model](#the-model) ·
[How it works](#how-it-works) · [Development](#development) · [How well it does](#how-well-it-does)

## Install

You need a Chromium browser, version 120 or newer. You don't need Node, a model server or
any other tools: Winnow comes as a zip that you load into the browser.

### Releases page

Winnow 0.2.0 is the first release candidate. Ads can appear briefly before removal.
Some layouts keep a blank space to prevent the article from moving. Winnow can miss
ads or hide something you need. Use **Show hidden items** and **Not an ad** to correct a mistake.

Look for `winnow-<version>.zip` under **Assets** on the
[GitHub Releases page](https://github.com/Herostwist/winnow/releases).
The automatic source archives require a build. If there is no published package yet,
you can [build it yourself](#build-it-yourself).

### Install from the Releases page

1. **Download** `winnow-<version>.zip` from the newest release on the
   [Releases page](#releases-page) (under *Assets*). The built-in model is inside it.
2. **Unzip** it: on a Mac, double-click the zip in Finder. That makes a folder called
   `winnow-<version>`. Move it somewhere permanent, for example your Documents folder, and
   rename it `Winnow` if you like. The browser loads Winnow from this folder every time it
   starts, so keep it there.
3. **Load it unpacked**:
   - Open your browser's extensions page by typing its address into the address bar:

     | Browser | Address |
     |---|---|
     | Chrome | `chrome://extensions` |
     | Brave | `brave://extensions` |
     | Edge | `edge://extensions` |
     | Arc | `chrome://extensions` (not yet checked in Arc) |
     | Dia | `dia://extensions` (checked in Dia 1.59) |

     If an address doesn't open, use the browser's own *Extensions → Manage Extensions* menu
     (in Dia, the macOS menu bar's **Extensions → Manage Extensions…**).
   - Turn on **Developer mode** (top right; on Edge it's in the left sidebar).
   - Click **Load unpacked** and choose your Winnow folder (the one with `manifest.json`
     directly inside it).

A welcome page opens to say Winnow is ready and to let you choose between manual and
automatic (the default) mode. Pin Winnow to the toolbar so you can see its badge. The
welcome page shows your browser's steps first and keeps the others under **Using a
different browser?**:

- **Chrome, Brave:** the puzzle-piece (Extensions) button → the pin next to Winnow.
- **Edge:** the puzzle-piece (Extensions) button → the eye (Show in toolbar) next to Winnow.
- **Dia:** in the macOS menu bar, **Extensions → Pin Extensions…**, tick Winnow, then
  **Save**. (**Extensions → Manage Extensions…** opens the extensions page.)
- **Arc:** not yet checked in Arc: look for an Extensions (puzzle-piece) button at the top
  of the sidebar and pin Winnow there.

### Updating

1. Download the new zip and double-click it in Finder. It makes a new folder, such as
   `winnow-0.2.1`.
2. Open your Winnow folder (the one you installed from). Check that `manifest.json` is
   directly inside and the folder contains only the old extension. Keep a backup
   outside that folder. Select everything inside it
   (<kbd>⌘A</kbd>) and move it to the Bin.
3. Open the new folder. Select everything inside it (<kbd>⌘A</kbd>) and drag it into your
   Winnow folder.
4. On the extensions page, press the reload arrow on Winnow's card.

Your settings, site rules and corrections are kept.

Winnow's identity is fixed (the manifest carries a public key), so its folder can be
anywhere. If you move or rename the folder, or would rather keep the new one, click **Load
unpacked** and choose the folder in its new place: it takes the old one's place with your
settings kept. Don't press **Remove** on Winnow's card unless you want to start again:
removing an extension deletes its settings and corrections.

### Install from a zip you already have

If you were given the zip, or built it (building puts `winnow-<version>.zip` and an
`INSTALL.txt` with these same steps in plain text in `release/`), do steps 2 and 3 above with that zip.

### Build it yourself

Use the latest Node 22 patch or a newer Node release and the checked-in dependency lockfile.

```sh
git clone https://github.com/Herostwist/winnow.git
cd winnow
npm ci
npm run package   # → release/winnow-<version>.zip and release/INSTALL.txt
```

Follow the [installation steps](#install-from-the-releases-page) with the ZIP in `release/`.
To check a downloaded ZIP, save the matching `.zip.sha256` file beside it. In that
directory, run `shasum -a 256 -c winnow-0.2.0.zip.sha256` on macOS or
`sha256sum -c winnow-0.2.0.zip.sha256` on Linux, substituting the downloaded version.
On Windows, compare `Get-FileHash .\winnow-0.2.0.zip` with the checksum file.
For development, `npm run build` writes `dist/`, which you can load unpacked directly (see
[Development](#development)).

**Upgrading from a version that needed a model server?** Your settings carry over. Winnow
switches to the built-in model and keeps your server address, model and key. The popup tells
you once, and Settings → Model switches back in one click.

## Using it

- **Automatic mode** is on by default. Winnow checks each page as it loads and checks new
  content as it appears. Winnow can hide a clearly labelled advert as it arrives, often before it is drawn.
  Other adverts can show briefly while the model checks them. Advert frames with no label
  can take several seconds on heavy pages, and some stay visible.
  To keep your place, Winnow can leave a blank space when
  an advert disappears. This can happen even before you scroll, especially with embedded
  adverts. Winnow tries to close the gap once it leaves the screen. If closing it would move
  the text you are reading, the gap can remain.
- **Manual mode**: Winnow checks a page only when you ask: click Winnow's toolbar button,
  then **Hide ads on this page** (or press <kbd>⌥⇧W</kbd>, Alt+Shift+W). Sites on **Always
  run on** still run automatically. Your saved hides also apply on sites you haven't paused.
  A run from the shortcut shows a small notice on the page ("scanning…", then what was
  hidden). To change the shortcut, open `chrome://extensions/shortcuts` (Edge:
  `edge://extensions/shortcuts`, Dia: `dia://extensions/shortcuts`, checked in Dia 1.59), or
  press **Change shortcut** in Settings, which opens the same page. In Arc this address has
  not been checked yet; if it doesn't open, open the extensions page from the browser's menu
  and choose *Keyboard shortcuts*.
- **This site**: in the popup, *Pause on this site* adds it to **Never run on**. *Run
  automatically here* adds it to **Always run on**.
- **Show hidden items** (popup) puts hidden items back, with an outline and **Not an ad** /
  **Hide again** buttons.
- **Not an ad** tells Winnow to keep the item visible on this site. It looks for the
  same content or the same place on the page, even if the item changes size.
  A redesign can break the match. If the item disappears again, repeat the correction.
  Corrections last 180 days. You can remove them in **Settings → Your corrections**.
- **Hide something Winnow missed** (popup): point at it and click. A click hides what is
  under the pointer; a click on the page's background does nothing. <kbd>↑</kbd>/<kbd>↓</kbd>
  or the bar's **Bigger** and **Smaller** buttons widen or narrow the outline; the scroll wheel
  and trackpad scroll the page as usual; <kbd>Esc</kbd> cancels. Something that covers most of
  the screen or the page can't be hidden this way (the bar says so), except a pop-up.
- **Pop-ups.** In a simple pop-up the outline is drawn round the whole of it and says
  "Pop-up": a click removes it with its dimmed background. **Smaller** goes inside, to
  one part. A pop-up that holds several things of the site's own (an account panel, a picture
  viewer) starts with its parts, and **Bigger** reaches the whole. Picking a part hides only that
  part. The rest of the pop-up stays open. For a whole pop-up, Winnow checks for a leftover
  backdrop, blurred text and blocked scrolling. It shows a progress message and checks for
  about two seconds that these obstacles are gone. If it can't show that, it puts everything back, hides nothing
  and suggests using the site's own close button. Some scripts only block real input, so a
  pop-up may return after you try to scroll or move the keyboard focus. If the page still
  doesn't work, use **Undo** or **Show it again**. Changes made by the site may need a reload.
- While the picker is open, clicks and taps go to Winnow, not to
  the page (an advert frame is outlined and hidden as one block, and a part of the page that is closed to
  extensions is named as such in the bar). Clicking the gap between
  items of a list or grid does nothing; **Bigger** still reaches the whole list. Without a
  mouse: the outline starts on the block in the middle of the screen, <kbd>←</kbd>/<kbd>→</kbd>
  move between blocks, <kbd>Tab</kbd> moves between the bar's buttons, and <kbd>Enter</kbd>
  hides; focus then moves to the notice's **Undo** (after a mouse pick it stays where it was).
  The notice closes after 8 seconds, or with <kbd>Esc</kbd>; after **Undo** focus goes back
  to where it was before the picker. A pick hides what was outlined and nothing else, apart
  from a heading or wrapper left empty by it. Winnow hides it on
  this site for 180 days, in manual mode too (as soon as the page loads, without pressing
  *Hide ads*), and at once in the site's other open tabs; only *Never run on* turns these
  rules off. Winnow waits for the page markup before checking the size of a saved
  container. If the site later adds content and the box grows to cover most of the page,
  Winnow can restore it and offer **Remove rule**. A saved pop-up rule goes through
  the same check on every visit. If the matching item is now part of the ordinary
  page, Winnow skips the rule. If the page
  can't be shown to work, the pop-up stays and Winnow says so once for that rule, with
  **Remove rule**. Winnow’s toolbar also shows when a rule was skipped. On the first three
  visits where a pop-up rule is applied, a notice on the page says so and offers **Undo**.
  If a click, key press or scroll reveals a problem, Winnow may restore the pop-up after that notice
  appears. If that happens after a click or key press, check whether the action worked
  before trying again. Winnow may offer **Show it again** so you can close the pop-up
  yourself. Winnow never repeats the action for you. It cannot confirm that a site
  saved an edit or received a submission. If a form stops working without a warning,
  open Winnow from the toolbar and choose **Show it again**.
  A reversed hide does not count toward the three visits. While the rule is
  active, the toolbar offers **Show it again** and **Remove rule**. Settings lists all rules.
- **Empty ad slots.** The popup counts hidden items that showed nothing but an ad caption
  apart from real adverts, for example "3 ads hidden · 2 empty ad slots". The badge shows
  the total.
- **Pages Winnow can't run on** (browser pages, the new-tab page, web stores, PDFs, files)
  show "Not available on this page" in the popup, with no site controls.
- **Highlight only** (Settings): outlines what *would* be hidden instead of hiding it, with
  the reason (for example "Would hide: labelled “Sponsored”"). Page parts the model called an
  ad but Winnow kept are outlined as "Not sure, left visible".
- The **badge** shows the number hidden on the tab. `…` means scanning (not
  shown while Winnow looks at parts a page adds later), `!` means a
  problem (the popup says which), and no badge after a scan means nothing was hidden. A grey icon means Winnow
  is paused on that site.

### Site rule patterns

Rules match the address of the page in the tab. Frames inside a page follow the page.
**Never run on** always wins. Enter one site, or paste several separated by commas, spaces or
new lines.

| Pattern | Matches |
|---|---|
| `example.com` | `example.com` and every subdomain (`www.example.com`, `a.b.example.com`) |
| `*.example.com` | subdomains only. **Not** `example.com` itself |
| `news.*` | any site whose first name part is `news` (`news.example.com`, `news.example.co.uk`) |
| `shop.*.com` | `shop.`, then one or more name parts, then `.com` |
| `*` | every site (Settings asks before saving it) |

A `*` stands for one or more whole name parts. Matching ignores case, ports and paths. If you
paste a full URL, Winnow keeps just its site. Names in other scripts (`münchen.de`) are shown
as typed. An ending on its own (`com`, `co.uk`) covers every site that ends that way, and
Settings says so. A site already on the other list moves, and Settings says that too. The
settings page has a live "Does this address match?" tester.

## Permissions, and why

| Permission | Why |
|---|---|
| `<all_urls>` host access | The content script has to see every page to find adverts. If you set up a local model server, the service worker also needs it to call that server (`http://127.0.0.1:…`) without CORS problems. |
| `storage` | Settings, site rules, your corrections and the API key, all in `chrome.storage.local` (never synced). |
| `scripting` | Winnow registers `auto.js` for an early start on eligible automatic sites. It can also inject a scan into a tab opened before installation and start a scan in a large embedded frame. |

The manifest declares `content.js` for the top page and `frames.js` for frames. In
**Automatic** mode (the default) it checks each page as it loads. In **Manual** mode it
does not scan a page until you press *Hide ads on this page* (or the site is on **Always run
on**). On sites matched by **Never run on** it does no scanning at all.

## Privacy

See [docs/PRIVACY.md](docs/PRIVACY.md). In short: no analytics, no accounts and no remote
code. With the built-in model (the default) Winnow makes **no network requests at all**. If
you configure a model server, requests go only to the address you entered. Page text sent to
it is cut to short snippets, URLs are reduced to hostnames, and form values are never read.

---

## What counts as an advert

Winnow aims to hide **paid placements by third parties**. The three categories below
define how we train and evaluate it. It can miss ads or hide something you want to keep.

**Must hide** (a miss if left; counted in recall): paid placements by a third party.
- Display and video creatives in ad slots.
- Sponsored, promoted or partner cards and posts.
- Paid search results, shopping ads and paid carousels.
- Sponsored product cards and sponsored brand groups on shops.
- Recommendation vendors' rails of paid links ("Around the web", "Promoted stories", "Paid Program").
- Advertorial teasers marked as paid ("Paid Post", "Partner content", "Anzeige", "Publicidad" and the like).

A complete hide includes the disclosure, heading and ad-information controls. A leftover
label or a visible part of the ad counts as a partial hide.

**May hide** (never a wrong hide if hidden, never a miss if left; reported separately).
- Empty or unfilled ad slots and their "Advertisement" captions.
- House adverts served through an ad slot: the site's own subscription or app creative in a standard ad slot or ad frame.
- Affiliate price boxes and "deals" tiles marked as commercial.
- A "Sponsored by" logo strip on a commercial site, where it stands alone and is not part of an article's or event's information.

**Must stay** (a wrong hide if hidden): everything else, in particular:
- The site's own promotions that are part of the page: subscribe and membership prompts, newsletter sign-ups, the site's own store, apps and events, "more from us", related and most-read rails, and sister-site links.
- Cookie and consent banners, paywalls, login prompts, and notification and survey prompts. They are annoying, but hiding them breaks pages.
- Sponsor and donor acknowledgements on non-commercial and open-source project pages, and inside article or event information ("Presented by" in an event listing).
- Editorial content about advertising, media kits and rate cards.
- Ad products' own dashboards and documentation, including demo creatives such as "Your creative here".
- User content, job listings, classifieds and marketplace listings that are the site's own inventory. Only the ones marked as promoted or sponsored are paid placements.
- Embeds and widgets: video and audio players, maps, charts, social posts, code sandboxes, comment systems, and payment and login frames.

When a unit mixes classes, the smallest paid item is the unit.
- A block holding one paid card among the site's own items loses only the card.
- A box the site itself labels "Advertisement" is hidden as one block when it contains only the ad. Winnow tries to keep nearby site controls, stories and media visible. A mixed box can stay visible when the boundary is unclear.

## The model

**Built-in (default).** A gradient-boosted tree model that runs in the extension's service
worker and takes well under a millisecond per page part. It was trained on 2,231 page parts from 134 real
sites (news, shops, search engines, forums) in ten languages, with 52 more sites held out
for testing (192 sites were crawled). Its labels came from a
27B-parameter model running locally, and samples were checked by hand. No filter list is
used to make or run it, and it is given no ad-network host names. See
[docs/TRAINING.md](docs/TRAINING.md) for how it was made and how to retrain it.

Winnow has no filter lists. Two caveats, for precision: its vocabulary of ad-slot names
includes `dfp` and `gpt`, the names of Google's ad-serving libraries that publishers put in
slot ids; and the model learned from training data that some class-name pieces go with ads,
some of which are vendors' prefixes. Nothing lists them.

A disclosure such as “Sponsored” may describe one card, a banner or an entire paid row.
Winnow checks the label's placement and the surrounding links, media and controls. It tries
to keep neighbouring stories and controls visible. A site can reuse an ad slot for a story,
or put a control inside the same box as an ad. Either can lead to a mistake.

The **label gate** averages two 300-tree models with 87 inputs each. It normally accepts a
label at 0.98 or above. Certain placements provide extra evidence, such as a paid product
among differently priced items or an ad-information button next to the disclosure.
An ordinary use of a word in a heading, menu or table can resemble a disclosure. Winnow
checks for those cases before hiding the item.

A separate **frame model** uses 200 trees and 48 inputs. It looks at the frame's shape and
a report from inside it. Waiting for that report can let an ad appear briefly. Links back
to the publisher count in favour of keeping a frame visible. When a site reuses a hidden
frame, Winnow can restore it on detecting a new publisher link, form field or media player.
This check can take a moment and may miss changes that have none of those signals. A slow
frame can stay visible if Winnow cannot tell what it contains. This also leaves some
image ads and unfilled spaces on the page.

**Languages.** Winnow knows the words for "advertisement" and "sponsored" in English, German,
French, Spanish, Portuguese, Italian, Dutch, Polish, Japanese, Chinese and Korean, and the
"sponsored" words of Turkish, Swedish, Norwegian, Danish, Finnish, Czech and Slovak. Some words
that also mean a small ad, a notice or a promotion (*annonce*, *anuncio*, *annuncio*, *reklama*,
*реклама*, *Werbung*) count only where the block is also shaped like an advert. The Arabic words
(إعلان, ممول) are known but rarely enough for a hide on their own: expect labelled adverts on
Arabic pages to stay. Other languages rely on the advert's shape and frames alone.

**Model server (optional, advanced).** In **Settings → Model** you can point Winnow at any
**OpenAI-compatible** server on your machine and use it instead of the built-in model. It is
slower (about a second per page part with a 4B model) and, with a small model, less accurate:
on round 3's held-out sites `Qwen3.5-4B` reached precision 0.92 and recall 0.63, against 1.00
and 0.75 for the built-in model of that round. Asking the server only about page parts the built-in model is unsure of
("hybrid") was measured too. It added 26 correct hides and 11 wrong ones (precision 1.00 → 0.97), so it isn't offered.

| Server | Start it | Address to give Winnow |
|---|---|---|
| **oMLX** (Apple Silicon) | Open the app and download e.g. `mlx-community/Qwen3.5-4B-4bit`. If API-key auth is on, copy the key. | `http://127.0.0.1:8000/v1` |
| **LM Studio** | Download a small instruct model (e.g. Qwen3 4B). In the *Developer* tab, *Start server*. | `http://127.0.0.1:1234/v1` |
| **Ollama** | `ollama pull qwen3:4b` then `ollama serve` | `http://127.0.0.1:11434/v1` |
| **llama.cpp** | `llama-server -hf Qwen/Qwen3-4B-GGUF:Q4_K_M --port 8080 --jinja` | `http://127.0.0.1:8080/v1` |

Enter the address, an API key if your server needs one, pick the model and press **Test
connection**. The test sends four real, full-size requests, exactly as Winnow does on a page,
and tells you whether the server is unreachable, the key was rejected, the model is missing,
the model is "thinking" instead of answering, or the request timed out.

**Thinking models.** Winnow asks for short answers and turns reasoning off in every way
servers understand: `chat_template_kwargs.enable_thinking=false` (oMLX, llama.cpp with
`--jinja`, vLLM), `enable_thinking=false`, `reasoning_effort:"none"` (Ollama) and
`think:false`. If a server ignores all of them, a reply that is only reasoning is retried
once. If it happens again, Winnow says so and suggests turning thinking off.

If the server stops answering, the badge shows `!` and the popup explains.

## How it works

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Summary:

1. The **content script** walks the page (including open shadow roots) in short time slices
   and finds candidate page parts (called *regions* in the code) from generic structure only: iframes and their wrappers,
   repeated feed or list cards, fixed or sticky bars, standard ad-slot shapes, blocks with a
   disclosure label such as "Sponsored" or "Anzeige" (also when drawn with CSS or split into
   letters), and blocks whose links mostly leave the site.
2. For each page part it builds a short **descriptor**: size, coarse position, a text excerpt,
   the disclosure label and where it sits, link hosts, frame host and title, image alt text,
   a few class tokens, and how the page part differs from its neighbours.
3. A **policy** in code first rules out what must never be hidden: dialogs and consent
   boxes, navigation, forms, players, titled embeds (videos, posts, maps, comments), a site's
   own list items, pictures and sections, and text that tries to steer the classifier. No
   model can override these rules. Page parts they settle are never scored, which on real pages
   is most of them.
4. The rest are scored by the **built-in model** in the service worker: about 115 structural
   features plus hashed words and class-name pieces (not hosts), fed to a small tree ensemble. It
   answers ad / keep / unsure, with thresholds chosen for 99.5% precision. With a model
   server, each page part instead goes to the server, and a hide also needs structural evidence
   (a disclosure label, an ad frame, or links to another site), because a general language
   model is easier to talk into "ad".
5. A page part is hidden only when the model says `ad` **and** no rule forbids it. *Unsure*
   page parts stay visible (and are outlined in highlight-only mode). Your own corrections come
   first: "Not an ad" is never overridden.

## Development

```sh
npm ci
npx playwright install chromium   # once, for e2e/eval and icon rendering
npm run build      # → dist/ (load this folder unpacked)
npm run dev        # rebuild on change; then reload the extension
npm test           # typecheck + unit tests
npm run e2e        # Playwright: real extension + fixture sites + mock model server
npm run eval       # accuracy/latency against a real model server (see below)
npm run audit      # real-site audit: what would be hidden on ~30 real pages (see below)
npm run perf       # main-thread cost on generated heavy pages (mock model)
npm run package    # → release/winnow-<version>.zip
bash scripts/test-package.sh  # verify and test that ZIP without rebuilding
npm run fixtures   # serve the fixture sites on :4180 (map *.test to 127.0.0.1 to browse them)
```

CI and the release workflow test the extracted ZIP in temporary Chromium profiles.
The archive check needs Bash, `shasum` and `unzip`. It verifies the checksum before
extraction and after testing, and compares the packaged install guide and licence
with their originals. To test a separate build without replacing an unpacked
installation, set `WINNOW_DIST` and `WINNOW_RELEASE` to separate scratch directories
before packaging. Keep `WINNOW_RELEASE` set when running the check.

### GitHub releases

Each push to `main` queues a [release build](.github/workflows/release.yml).
Pull requests and other branches run [CI](.github/workflows/ci.yml) without publishing.
The first release uses the version in `package.json`. Later builds increment the
highest stable `vX.Y.Z` tag by one patch, unless the checked-in version is higher.
To start a new minor or major series, raise the version in `package.json` and
`package-lock.json` together. The workflow adjusts its own checkout only.

After the unit and Chromium tests pass, GitHub publishes the tested ZIP, checksum
and `INSTALL.txt` on a tag pointing to the pushed commit. A rerun leaves an existing
release intact. To rebuild a published version locally, check out its tag, run
`npm version --no-git-tag-version --ignore-scripts --allow-same-version X.Y.Z`
with the tag's numeric version, then run `npm ci` and `npm run package`.

Evaluation splits, human annotations, captured pages, review evidence and local
training results stay outside the repository. The extension and offline tests
use the bundled model and included fixtures.

`npm run eval` needs a running model server. It reads `WINNOW_BASE_URL` (default
`http://127.0.0.1:8000/v1`) and `WINNOW_API_KEY`. Without `WINNOW_API_KEY` it falls back to
oMLX's `~/.omlx/settings.json`, which it only reads and never stores. Options:
`--models a,b`, `--fixtures news,feed`, `--set own|thirdparty|all`, `--timeout 20000`
(default: the shipping request deadline), `--threshold 0.7`, `--runs 2`. Every run is headless; `--headed` opens a visible window
and is opt-in only (it steals focus on macOS). The
developer's own fixtures and the independent reviewer's pages (`fixtures/thirdparty/`) are
reported separately; requests that run out of time are counted as timeouts. Results are
written to `eval-results/`.

`npm run audit -- [urls.txt]` opens real pages (default list: `audit/urls.txt`) in
Playwright's Chromium with the extension in highlight-only mode, accepts cookie walls the way
a visitor would, presses *Hide ads*, scrolls, and writes
`audit-results/<timestamp>/report.html`: a crop of every page part Winnow would hide with the
model's verdict, the rule and reason, and the descriptor; a sample of kept page parts; and
timings and errors per page. Pages that answer 403 or a bot challenge are skipped and listed.

To run the e2e smoke test against a real server:
`WINNOW_E2E_REAL=1 WINNOW_MODEL=<id> WINNOW_API_KEY=<key> npm run e2e`.

Debug mode (Settings → Advanced) logs request timings to the page and service-worker
consoles, shows p50/p95 latency in the popup, and tags candidate page parts with
`data-winnow-cand` / `data-winnow-verdict` attributes.

The manifest carries a fixed public key (`key`), so the extension id is
`gofhddekmpdgflakndkbebffoohlkhph` whichever folder Winnow is loaded from, and its storage
follows it. No private key exists for it: a Chrome Web Store listing would get its own id.

## How well it does

The measurements below are historical. Changes to page layout, the ads served and the
detector can all change today's results. The classifier can only score regions Winnow finds.
Accuracy on saved regions excludes undiscovered ads and cannot measure whole-page recall.

**Round 6 (the label gate), measured on sites never used for training or tuning:**
- **Ad-free pages:** 0 hides on 1,669 pages in 28 languages. The round-5 code made 59 wrong hides on the whole corpus.
- **Ad sites:** on 1,915 ad-site pages (318 sites), about 4.6 wrong hides per 1,000 hides (95%: 0.15–10.9), or 1.6 per 100 pages. Every doubtful hide was checked by eye.
- **Labelled ads hidden whole:** 36% on unseen sites and 62% on a fresh list run once, down from 56% before the gate.
- **Unlabelled banners hidden:** about 55%, and text link blocks under 10%.

See the CHANGELOG for what changed. The tables below are from round 5, before the gate.

**Labelled units on real pages** (`npm run labelled`, the round 5 build in a real browser).
An independent script looks for visible disclosure labels and checks what happened to each
unit and to the items beside it. It can group a disclosure with unrelated content.

| List | Pages with labels | Labelled units hidden (95% CI over pages) | Partly hidden | Shops | Search | Publishers | Items beside a unit hidden |
|---|---|---|---|---|---|---|---|
| Dev (used while fixing) | 22 | 197/254 = 77.6% (67.1–86.4%) | 17 | 122/147 | 35/35 | 40/72 | 0/91 |
| Final (not used for fixes; its results were read once this round to catch a regression) | 22 | 240/262 = 91.6% (86.8–95.2%) | 12 | 193/207 | 30/30 | 17/25 | 0/96 |
| Reviewer 3's list (`audit/labelled-reviewer3.txt`) | 20 | 80/116 = 69.0% (41.2–88.7%) | 7 | 38/63 | 23/24 | 19/29 | 0/63 |
| Third list, run once at the end (`audit/labelled-third.txt`) | 11 | 13/56 = 23.2% (2.5–65.0%) | 4 | – | 1/1 | 12/55 | 0/17 |

The goal was 90% on any list; only the Amazon-heavy final list reaches it. Shops other than
Amazon (Walmart, Newegg) and publishers' labelled teasers are missed most: units never
discovered, labels without placement evidence, and units a never-hide rule protects. The
third list, measured once and never used for fixing, is the honest figure for publishers.

**Wrong hides from ad words used as content** (`npm run control`, every hide checked by hand):
0 on reviewer 3's 52 content pages (`audit/control-words.txt`, automatic and audit mode),
0 on 15 content pages written after the last fix and run once (`audit/control-unseen3.txt`),
0 on 83 popular pages (`audit/control-main.txt`; 156 hides, all ads or empty ad slots, two of
them sister-site promotions), and 0 on 56 offline pages and reviewer 3's adversarial pages
(e2e). Two earlier untuned sets found 3 wrong hides, which were fixed (see CHANGELOG).

**Held-out sites** (52 sites the model never saw; Italian and Japanese never seen at all;
ground truth is the 27B teacher, which a hand check of 152 labels found wrong 2.6% of the
time; intervals are a bootstrap over sites):

| | Precision (95% CI) | Recall (95% CI) |
|---|---|---|
| All held-out page parts (466 ads) | 0.97 (0.91–1)* | 0.84 (0.75–0.91) |
| Sites first crawled this round (103 ads) | 1.00 (1–1) | 0.94 (0.50–0.99) |
| Page parts that own a disclosure label (329 ads) | 0.96 (0.89–1)* | 1.00 (1–1) |
| Unlabelled page parts (137 ads) | 1.00 (1–1) | 0.47 (0.35–0.60) |

\* All 12 wrong hides come from two pages (GameSpot write-ups followed by an ad slot, a
Wikipedia section titled "Sponsored expeditions"), stored from an older build. Both
patterns were addressed after this evaluation.

It finds labelled ads and sponsored cards best, and frames that an ad server names or
captions. It finds advert frames with no label, caption or slot name, unlabelled image banners
and text link blocks least often: without a label it needs to be very sure (p ≥ 0.9975), and
unsure page parts are left visible. Full tables are in `training/results/heldout.json`.

## Licence

MIT — see [LICENSE](LICENSE).
