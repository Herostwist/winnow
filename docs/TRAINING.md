# Training the built-in model

Winnow's default backend is a small classifier that ships inside the extension
(`assets/model/winnow-gbm.json`, 600 trees, a 764 KB file) and runs in the service worker. It needs no
server and no network. This document explains how it is made and how to make it again.

**No filter list is used in the shipped pipeline.** No EasyList, uBlock or other list, rule or
ad-domain database is read by the extension, the crawler, the labeller, the features or the
model. One exception, outside that pipeline: during the earlier research spike
(`research/builtin-spike`, kept locally), EasyList was used offline as a spot-check aid only, to find regions
where it and the teacher disagreed so they could be looked at by hand. Nothing derived from it was shipped, used
as a feature or used as a label, and the list itself is not in the repository. The labels come
from a large local language model (the "teacher") that reads the same region descriptions
the extension produces. A sample was checked by hand against screenshots, and the labels
that check found wrong were corrected (`training/label/human_labels.jsonl`).

The public source includes the shipped weights and training code. Paths below
for collected data, human corrections, evaluation lists and result files refer
to local experiments. Repeating the process requires collecting and annotating
a new dataset. Building and running the extension needs none of those files.

## Pipeline

```
crawl (Playwright Chromium + the extension's own extractor)
  → crop region screenshots
  → candidates (one row per region, de-duplicated per site)
  → teacher labels (27B model on a local server)
  → carry earlier labels to regions that recur (same site, same descriptor signature)
  → dataset split by brand (Italian and Japanese sites held out whole; the labelled-final
    list's brands left out entirely)
  → features (the same TypeScript the extension runs)
  → train LightGBM + logistic regression, choose thresholds and decision policy
  → JS/Python parity check
  → held-out evaluation
```

| Step | Command | Output |
|---|---|---|
| 1. Build a crawl copy of the extension | `WINNOW_DIST=.build-crawl npm run build` | `.build-crawl/` |
| 2. Crawl | `WINNOW_DIST=.build-crawl node training/collect/crawl.mjs 6 [filter]` | `training/data/raw/<site>/p<k>.json` and screenshots (a site that hangs is dropped after 5 minutes) |
| 3. Crop | `uv run --no-project --with pillow python -I training/collect/crop.py` | `raw/<site>/crops/*.jpg` |
| 4. Candidates | `node training/collect/build_candidates.mjs` | `training/data/candidates.jsonl` |
| 4b. Carry earlier labels | `node --experimental-strip-types training/label/carry.mjs r3` | reuses `teacher_labels-r3.jsonl` / `teacher_vision-r3.jsonl` for regions with the same site and descriptor signature |
| 5. Pick regions to label | `node training/label/select.mjs` | `training/data/select.json` |
| 6. Teacher labels | `node training/label/teacher.mjs --select select.json --conc 3` | `training/data/teacher_labels.jsonl` (resumable) |
| 7. Dataset | `node training/label/make_dataset.mjs` | `training/data/dataset.jsonl` |
| 8. Features | `WINNOW_TOKENS=pieces,nohosts node --experimental-strip-types training/train/featurize.mjs` | `training/data/features.jsonl` (the token set is recorded and written into the weights) |
| 9. Train | `(cd training/train && uv run python train.py)` | `assets/model/winnow-{gbm,lr}.json`, `training/results/train.json` |
| 9b. Token ablation | featurize with another `WINNOW_TOKENS`, then `train.py --tag <name>` | `training/results/train-<name>.json`, weights under `results/ablation/` (never shipped) |
| 10. Parity | `node --experimental-strip-types training/train/parity.mjs gbm` | fails if JS and Python disagree |
| 11. Held-out evaluation | `node --experimental-strip-types training/eval/heldout.mjs [--server <model> [--hybrid]]` | `training/results/heldout*.json` |
| 12. Spot-check sheets | `uv run --no-project --with pillow python -I training/label/contact_sheet.py <uids.json> <dir>` | contact sheets for a human check |

Then rebuild the extension (`npm run build`) so the new weights land in `dist/model/`.

Requirements: Node 22+, [uv](https://docs.astral.sh/uv/) for Python 3.12 (numpy, scipy,
scikit-learn, LightGBM, pinned in `training/train/uv.lock`), Playwright's Chromium
(`npx playwright install chromium`), and an OpenAI-compatible server running the teacher
model. The key is read from `WINNOW_API_KEY` or `~/.omlx/settings.json` at runtime and is
never written anywhere.

`training/data/` holds pages and screenshots of third-party sites. It is git-ignored and
not redistributed; anyone retraining crawls their own copy.

**What can and cannot be reproduced.** Without `training/data/`, the held-out figures below
(`training/results/heldout.json`) cannot be recomputed from this repository: they are the
output of `heldout.mjs` on our crawl, and a fresh crawl of the same sites gives different
pages and different numbers. The scorer parity check (`parity.mjs`) also needs
`training/data/`. What anyone can check without our data: accuracy on live pages
(`npm run labelled` with the URL lists in `audit/`, and `npm run control` for wrong hides on
pages full of ad words), and the offline fixtures and reviewer pages under `fixtures/`
(`npx playwright test`). Those are the figures to trust first.

## 1. Crawl

`training/collect/sites.tsv` lists 239 public sites: news, blogs, recipes, reference, shops,
search engines, forums and video sites, in English, German, French, Spanish, Italian,
Japanese, Dutch, Polish, Portuguese and Swedish. It names sites only, never ad hosts. Round 4
added 52 (marked `r4`): 20 shops' search results (Walmart, Target, Best Buy, Currys, John
Lewis, Wayfair, Home Depot, Otto, idealo, MediaMarkt, Cdiscount, Fnac, PcComponentes, El
Corte Inglés, Ceneo, x-kom, Empik, Coolblue, AliExpress, Kaufland), 5 search engines
(Brave, Startpage, Qwant, AOL, Mojeek), 14 publishers and 12 Polish sites. Sites whose
brand is on the labelled-final list (`audit/labelled-final.txt`: Amazon, eBay, Bing,
DuckDuckGo, Yahoo, The Telegraph, FAZ, Le Figaro and others) are never crawled for
training, so that list stays unseen.

For each site the crawler opens the home page and two article pages in Playwright's
Chromium. On each page it clicks a consent button if there is one, scrolls through, and asks
the extension (in debug mode) for a **probe**: every region its discovery step finds, with
the descriptor it would send to a model and the policy's precheck. The training data is
therefore exactly what the extension sees in use. It never comes from a separate scraper.
Viewport screenshots are taken at each scroll step, and `crop.py` cuts out each region.

Round 4's crawl reached 192 of the 222 eligible sites (534 pages, 19,422 regions after
de-duplication). Slashdot, Forbes, Digital Trends, Healthline and a few others answered 403
to an automated browser. Four sites hung and were stopped: heise.de, ilmeteo.it, money.pl
and fakt.pl, of which only fakt.pl's home page was kept. The crawler now drops a site after
5 minutes.

## 2. Teacher labels

The teacher is `Qwen3.8-27B-oQ4e-fp16-mtp` on a local oMLX server, at temperature 0 with
thinking off. It reads the page context and up to 10 region descriptions per request, in the
same serialisation the extension uses for server models, plus a line of structural facts.
It answers `a`/`k`/`u` (ad / keep / unsure) with a confidence. The prompt
(`TEACHER_SYSTEM` in `training/label/teacher.mjs`) defines an advert, lists the hard cases
(own promotions, newsletter boxes, related links, affiliate links inside an article, cookie
dialogs) and includes nothing from any list.

All regions that no never-hide (F) rule settles are labelled. So is a sample of up to six
F-settled regions per site and rule, to measure what the F-rules cost.

**Vision.** `--vision` sends one region per request along with its screenshot crop. On 117
stratified regions the vision and text labels agreed on 111 (88 of 90 clear ad/keep). On
regions with no text, which the description alone can't tell apart, vision changed 18 of 102
text-"ad" labels (14 to keep). So vision labels were used for the 126 image-only regions the
text teacher called ad or unsure, and they replace the text label there.

Vision is not always right. The audit found 7 Ars Technica story thumbnails that it had
called ads.

**Human labels.** `training/label/human_labels.jsonl` overrides both teachers. It holds the
spot-check disagreements, the GameSpot gallery items, which carry an "Advertisement" slot
nested inside editorial write-ups, and the audit's Ars Technica thumbnails. It also marks 4 PC
Gamer video cards as unsure, which drops them from training: their "Sponsored" label was a
`display:none` template tag, which the extractor no longer reads. Each row says why.

**Carrying labels.** A region that recurs between crawls (same site, same descriptor
signature) keeps its earlier teacher label: 1,895 text and 132 vision labels came over from
round 3, and 1,729 regions were newly labelled (all not settled by a rule; of the
rule-settled sample only what had been labelled before the queue was cut, to save time).
57 new image-only regions got a vision label.

**Round-4 spot-check.** 40 regions from the new sites were checked against their crops. The
teacher was inconsistent on AliExpress: 47 product cards with the visible "Ad" badge were
called ads and 7 identical ones keep. Those 7 are corrected in `human_labels.jsonl`. An
elDiario header slot whose crop shows the consent wall was checked against its descriptor (an
empty slot named `ad` with a CSS "publicidad" label) and left as an ad.

**Spot-check (round 3).** 160 regions were drawn in four strata: built-in hides, native cards, teacher
ads the model missed, and teacher keeps. They were judged against their crops and
descriptors with `contact_sheet.py`. 152 could be judged, and the teacher was wrong on 4 of
them: 2.6% (Wilson 95% CI 1.0–6.6%). Details are in `training/results/spotcheck.json`.
Crops can mislead: a consent banner captured over an ad slot looks like a dialog.

## 3. Split

Whole **brands** go to one side or the other (amazon.de and amazon.fr are one brand), so no
site's layout or template leaks from training into test. Every Italian and Japanese site is
test-only, which measures languages the model never saw. About 22% of the remaining brands
(a fixed hash, salt `winnow-r4`) are also test. Hyper-parameters and thresholds are chosen by
5-fold cross-validation grouped by brand, on development brands only.

Held-out scores are given three ways: pooled, with 95% intervals from a bootstrap over
brands (2,000 draws), so one large site can't make the interval look tighter than it is;
capped, with no brand contributing more than 5% of the rows; and on the **fresh** sites,
first crawled in round 4 and never looked at while the rules were tuned.

## 4. Features (`src/shared/features.ts`, version `wf5`)

The same TypeScript computes features in training (`featurize.mjs`) and in the extension,
and `parity.mjs` checks the raw classifier against the saved Python probabilities.

The `wf5` training vectors include a text feature for short phrases beginning with
“Sponsored” or “Promoted”. Discovery now requires a stricter disclosure so a heading
such as “Sponsored expeditions” can remain ordinary content. For a phrase that only
matches the old text feature, `scoreForPage` also evaluates the same trees with the
feature switched off. It uses the lower probability for the verdict and for the frame
model. The service worker and the offline policy evaluation both use this conservative
score. A difference between that score and the raw Python probability can be intentional.
The raw comparison still uses the original tolerance and decision threshold.

* **117 dense features.** New in `wf5`: whether the region owns a strong disclosure label
  (it is that label's unit) and whether it holds a labelled item among other content. Region kind and tag; position, size and standard ad sizes; the
  structural facts (in-article, link list, form, player, dialog); how a disclosure label
  was found (own text, CSS, aria) and where; link counts, off-site share and redirect-resolved
  hosts; frame facts; whether class/id names look ad-like; text cues (disclosure words in 10
  languages, call-to-action, prices); context (heading, peer regions); which PERMIT rule
  holds; whether the site's own name appears in the text.
* **Hashed tokens (2^18 buckets, FNV-1a).** Class and id pieces; label words; image alt
  words; text words, bigrams, 4-gram characters and CJK character bigrams; heading and
  context words. Frame and link hosts are reduced to "same site" / "other site".

Nothing is looked up in a list.

**Vendor tokens (ablation).** Raw class 4-grams and host names let a model learn vendor names
(an ad network's host, a widget's class prefix). Six token sets were trained on the same
split (`training/results/train-*.json`):

| Token set | CV recall | Held-out precision | Held-out recall (by-site 95% CI) |
|---|---|---|---|
| all (class pieces + 4-grams, hosts) | 0.860 | 0.933 | 0.854 (0.77–0.91) |
| class pieces, hosts | 0.869 | 0.923 | 0.863 (0.78–0.92) |
| no class tokens, hosts | 0.842 | 0.933 | 0.856 (0.77–0.91) |
| all, no hosts | 0.842 | 0.929 | 0.852 (0.76–0.91) |
| **class pieces, no hosts (shipped)** | 0.864 | 0.933 | 0.856 (0.77–0.91) |
| no class tokens, no hosts | 0.847 | 0.927 | 0.856 (0.77–0.91) |

(Raw model at its own cross-validated threshold, before the no-label threshold below.) The
differences are within noise, so the shipped model drops the vendor-specific tokens: no host
names and no class 4-grams, only whole class pieces such as `sponsored` or `promo`.

## 5. Models, thresholds, policy

* **LightGBM** (shipped). The trees are exported to JSON and walked in plain TypeScript
  (`src/shared/builtinModel.ts`), with the same `<=` split and float32 thresholds as LightGBM.
* **Logistic regression** (`winnow-lr.json`), the fallback and baseline.

`adAt` is the lowest threshold at which cross-validated precision of the hides is at least
99.5% at that threshold and every one above it. `keepAt` is where at most 3% of the teacher's
ads score lower. Scores between the two are `unsure`, and those regions stay visible.

**`adAtNoLabel`.** A region with no strong disclosure label must score higher. In round 4,
the cross-validated precision of unlabelled hides was 1.00 at 0.97, but held-out sites had 7
wrong unlabelled hides at 0.97 (Bild story teasers, dictionary.com's promotions of its own
products) and none at 0.99. The model's confidence alone carries over to unseen sites less
well than a publisher's label does. So `adAtNoLabel` sits above every unlabelled
out-of-fold keep, and at least at 0.99 (the threshold the previous release shipped with).
That floor was set **after** seeing the held-out results, so held-out precision for
unlabelled regions is no longer a clean estimate. The clean checks are the fresh sites and
the labelled-final list, which were never used for any choice.

Rows settled by an F-rule are left out of training and scoring, with one exception. Rows
settled by **F11** (pictures linking to the site's own pages, added after the audit) stay in
training (`TRAIN_THROUGH`). They are scored the way the extension runs, with F11 applied.
Dropping them from training cost 6 points of held-out recall elsewhere. F11 itself
removed no teacher ad.

`train.py` also decides whether a built-in hide must **also** satisfy a PERMIT rule
(`shared/policy.ts`). It chooses thresholds for both policies at the same precision target
and keeps the one with higher cross-validated recall. The choice is written into the
weights (`requiresPermit`), and a unit test checks that it matches `BUILTIN_REQUIRES_PERMIT`
in `policy.ts`. The never-hide (F) rules always apply, whatever the model says.

## 6. What is measured

* `training/results/train.json`: cross-validated and held-out precision and recall, with
  Wilson 95% intervals, for both policies.
* `training/results/heldout*.json`: held-out sites by language and by kind, for the
  built-in model, the server model and the hybrid.
* `training/results/spotcheck.json`: the manual spot-check of teacher labels against crops.
* `npm run eval -- --set heldout` runs the held-out evaluation from the main eval script.

### Results (shipped weights, round 4)

| | Rows | Sites | Ad | Keep | Unsure |
|---|---|---|---|---|---|
| Development (not F-settled) | 2,247 | 134 | 1,110 | 1,121 | 16 |
| Held-out (not F-settled) | 909 | 52 | 466 | 438 | 5 |
| F-settled sample, dev / held-out | 735 / 371 | | | | |

The held-out sites include 10 fresh ones (first crawled in round 4: shops, publishers, Polish
sites). LightGBM, 600 trees of 31 leaves; `adAt` = 0.951, `adAtNoLabel` = 0.9975 (0.99754 in the weights),
`keepAt` = 0.013. Scored by `heldout.mjs`, as the extension decides (F-rules, L1, both
thresholds). The "by site" interval is the brand bootstrap.

| Held-out | Precision (95% CI by site) | Recall (95% CI by site) | tp / fp / fn |
|---|---|---|---|
| All | 0.970 (0.91–1) | 0.843 (0.75–0.91) | 393 / 12 / 73 |
| Capped at 5% a brand | 0.972 (0.91–1) | 0.840 (0.75–0.91) | 384 / 11 / 73 |
| **Fresh sites** | **1.00** (1–1) | **0.942** (0.50–0.99) | 97 / 0 / 6 |
| **Labelled units** (region owns a strong label) | 0.965 (0.89–1) | **1.00** (1–1) | 329 / 12 / 0 |
| Other regions (no owned label) | 1.00 (1–1) | 0.467 (0.35–0.60) | 64 / 0 / 73 |

**The 12 wrong hides** are all from two pages whose stored descriptors the current extractor
no longer produces: 10 GameSpot gallery write-ups, each followed by an "Advertisement" slot,
and 2 Wikipedia blocks whose section is titled "Sponsored expeditions". Both were fixed in
the extractor after this evaluation (a label at the foot of a block, after its text, captions
what follows, rule F14; "Sponsored expeditions" is no longer a disclosure). The same two live
pages, re-checked with the shipped build (`npm run labelled`), have no write-up and no
Wikipedia block hidden. Without them, held-out precision is 393/393. That figure is
counted, not measured on fresh data.

* **Cross-validated (dev, by brand):** precision 0.998, recall 0.79 at `adAt`.
* **AUC (held-out):** 0.957 (`training/results/train-pieces-nohosts.json`, the shipped configuration).
* **By language (recall):** de 0.92, en 0.90, ja 0.94, pl 0.81 (was 0.11), it 0.72, fr 0.82,
  es 0.50. Precision is 1.00 in every language but English (0.93: the 12 above).
* **By kind (recall):** card 0.97, labelled 0.88, iframe 0.81, odd-card 0.66, overlay 0.62,
  banner 0.44, link-block 0.07. Unlabelled banners and link blocks pay for `adAtNoLabel`.
* **Parity:** max |p_JS − p_Python| = 3.4e-7 (GBM), 0 verdict flips over 4,232 rows; about
  0.3 ms a region in Node, features included.
* **What the F-rules cost:** of 371 F-settled held-out regions, the teacher called 16 ads
  (F8 5, F14 4, F6 2, F4 2, F12 2, F9 1).

## 7. The label gate (round 6)

The gate answers one question for a disclosure word and the unit it was found on: *is this
word this unit's disclosure?* It replaced round 5's hand-written "placement evidence" passes,
which an independent check showed hid dictionary entries, search results and glossary cards
(any unit holding an iframe, or whose links mostly left the site, passed).

- **Rows.** Every (label, unit) pair the content script described while crawling
  (`scripts/corpus.mjs`, which records `gateX` from `content/gate.ts`).
- **Positives.** Pairs on ad-carrying sites the teacher judged *advert* or *empty slot* from
  a screenshot of the unit (`training/label/judge.mjs`, crops at 768 px, thinking off; a
  dialog covering the crop is answered *unsure* and dropped).
- **Negatives.** Pairs the teacher judged *not an advert* or *part of a larger unit*, and
  every pair on the **ad-free corpus** train split: 3,290 pages from sites with no ads whose
  content uses the label words in 28 languages (`scripts/adfree-urls.mjs`, `audit/adfree/`),
  plus 157 collection, job-board and topic-list pages (`audit/adfree/extra-train.txt`). Two
  real sponsor units found on that corpus (PyPI's and ESLint's EthicalAds) are on an
  allow-list (`audit/adfree/allow.json`).
- **Splits.** Ad-carrying sites are split by registrable domain (`audit/adsites/`: seen, tune,
  val, untouched); only seen/tune sites, the checker's dev pages and the pool-tune pages
  train. The ad-free corpus is split by site (Wikimedia projects per language host); its test
  split never trains. Page-level counts (iframes, elements) are zeroed: they tell an ad site
  from an ad-free one, not a label from a word.
- **Model and threshold.** LightGBM, 300 trees of 15 leaves, 5-fold cross-validation grouped
  by site. `adAt` is the lowest threshold with no ad-free negative above it out of fold and
  teacher precision of at least 98% (round 6 used 0.981). To train a single gate, run
  `(cd training/train && uv run python ../gate/train_gate.py --prec 0.98)` → `assets/model/winnow-gate.json`
  and a parity sample checked by `tests/unit/gate.test.ts`.
- **Diagnostics.** `training/gate/fps.py` (highest-scoring negatives), `probe.py` (count
  rows matching a condition before adding a guard), `score_dir.mjs` (gate scores of a crawl),
  `wrong_hides.py` (wrong-hide rates on a judged crawl, with a by-eye review file that
  overrides the teacher) and `banner_recall.py` (banner and link-block recall on a crawl judged
  with `judge.mjs --what banners`).

## 8. Several judges and agreement labels (round 7)

Round 7 checks the teacher against other judges before its labels train anything.

- **Calibration set.** 233 units (`audit/calib/items.jsonl`) drawn across classes (filled
  adverts, empty slots, house promos, native cards, look-alike content). 229 carry a by-eye
  label (`audit/calib/truth.json`). Every judge runs on it first
  (`training/calib/run.mjs`, `training/calib/batch.mjs`), and `training/calib/agree.py`
  writes the agreement table by class to `training/results/calib.json`.
- **Judges.**
  - Local: the teacher (27B) and `Qwen4-35B-A3B-oQ4e-mtp` on the same oMLX server, one
    model loaded at a time, thinking off.
  - Cloud, for small jobs only (calibration, adjudication, final measurements): DeepSeek
    V4.1 Flash via `opencode`, GPT-6 Luna via the Codex CLI (low effort, read-only
    sandbox) and Grok 4.7 via the Cursor CLI (low effort, ask mode, text only). Each is
    given only what came from public pages (unit text, descriptor, crop) as a pure
    classification question, from an empty scratch directory, two calls at a time at most,
    and every answer is cached by a hash of its input (`.cache/judge-*`).
- **Agreement labels.** `training/label/ensemble.py` merges two judges: where they agree the
  label trains at full weight; where they disagree, an adjudicating judge decides at half
  weight; without one, the row is marked `disputed` and dropped
  (`JUDGE_FILE=judge-ens.jsonl` for `train_gate.py` and `train_frames.py`). Disagreements in
  measurement sets are looked at by eye instead.
- **Provenance.** Every round-7 number names its judge and the calibration correction
  applied to it (`reviews/dev-round7.md`).

### The definition: three classes (round 7)

The product definition is in the README ("What counts as an advert"). In training it reads as
follows (`training/label/classes.mjs`, `classes.py`):

| Judge verdict | Evaluation class | Training the hide decision |
|---|---|---|
| `advert` | MUST HIDE: counted in recall, a miss if left | positive |
| `empty` (empty ad slot or its caption) | MAY HIDE: neither miss nor wrong hide | positive (`--empty-weight`, default 1.0) |
| `house` (house advert in an ad slot, marked affiliate box, standalone sponsor strip) | MAY HIDE | in neither set (`--may-weight` can add it) |
| `part`, `not` | MUST STAY: a wrong hide if hidden | negative |

**Why an empty slot trains as a positive.**
- Hiding an ad slot is right whether it is filled or empty.
- Ad networks often serve nothing to a headless crawler, so a slot empty in the crawl is usually a filled advert in a real browser.
- The judges' filled/empty call is unreliable. In a by-eye check of 50 rows both judges called empty (`audit/calib/empty-sample-review.json`), 47 were ad slots (3 uncertain, none clearly not) and 22 actually showed a creative.

**Two cloud judges** (`cloud_agree.mjs`, rules in `mergeTrain`):
- both hideable (advert or empty) → positive;
- both `part`/`not` → negative;
- `house` with `house` or `empty` → in neither set.

A row is disputed, and goes to the third vote, only in these cases:
- hideable against MUST STAY;
- `advert` against `house`;
- a verdict with no class (`unsure`).

With `--third judge-local.jsonl`, a disputed row whose third verdict has the same training class as one of the two cloud verdicts takes it (`by: '2of3'`). A row still split stays out.

**Evaluation labels** (`mergeEval`):
- paid against not paid needs both judges;
- filled against empty is decided by the judges that see the screenshot (Luna, and the local vision vote). Grok is text only.

Every row of an evaluation set where the screenshot judges disagree, or the two cloud judges are split, is looked at by eye.

**Counts:**
- Recall is reported two ways: on MUST HIDE, and on all hideable ad slots (MUST HIDE plus empty slots). The second is what a user with a real browser sees.
  - `banner_recall.py` gives `recall` and `recallHideableSlots`.
  - `train_frames.py` gives `filledRecall` and `hideableRecall` on tune.
- `wrong_hides.py` leaves hidden MAY HIDE units out of the judged hides (`mayHideHidden`).
- `calib/agree.py` prints the three-class table and the hideable-against-MUST STAY table. The second governs wrong hides.

**Prompt:** `JUDGE_SYSTEM` in `training/label/judge.mjs` is used by `batch.mjs` and the local judges. The older teacher prompt (`teacher.mjs`) is binary and no longer labels training rows.

**Splits:** `train_gate.py` no longer trains on tune sites; `--with-tune` restores round 6.

## Bundled classifiers

The region classifier file uses feature version `wf5` and 117 dense inputs. Hashed class
tokens use pieces of names. Host tokens are disabled. Its weights are loaded from the
extension package. The other two classifiers are compiled into JavaScript.

| Task | Source file under `assets/model/` | Trees | Cutoff |
| --- | --- | ---: | ---: |
| Region | `winnow-gbm.json` | 600 | 0.9510356 with label, 0.99754 without |
| Disclosure | `winnow-gate.json` | 300 + 300 | 0.98 for the mean probability |
| Frame | `winnow-frame.json` | 200 | 0.9978 |

The disclosure model has 87 features. Its main component was fit on 9,428 rows from
389 sites. The partner component comes from the earlier gate. The single training command
in section 7 produces one component. Preserve the bundled pair to reproduce a release.
The frame model uses 48 features and was fit on 3,337 rows from 388 sites. A threshold
alone cannot authorise a hide. The extension first checks the protected content rules.
The optional experimental reader is excluded from release archives.

## Licences

The training code is part of Winnow (MIT). The shipped weights are derived from labels
produced by the teacher model, `Jundot/Qwen3.8-27B-oQ4e-fp16-mtp`. That is a community
quantisation whose model card and bundled `LICENSE` say Apache-2.0, "following the source
model". Apache-2.0 places no restriction on using a model's outputs to train another model.
This was read from the local copy's files and not checked against the upstream release.
If you use a different teacher, check its licence before you redistribute weights you
trained with it. The crawled pages and screenshots belong to their sites and are not
included in the repository.
