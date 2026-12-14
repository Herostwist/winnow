# The reader

> **Not shipped.** On 12 December 2026 a trained reader (build `.build-r9e`) failed its gate: on
> the ad-free test pages it hid headlines in search results that highlight the word "sponsored".
> Normal builds omit the reader. The zip packager rejects experimental artifacts.
> Even in an experimental build the reader cannot override F6 or a model keep decision.
> These protections postdate the trial below.

The reader is a small multilingual text classifier that runs inside the extension. It looks at a
unit the gate has already picked out (a label candidate, a banner, a frame or a link block) and
gives the probability that it is an advert, from text that the extension builds for that unit.
An experimental build requires the explicit `WINNOW_READER` setting described below.

It decides only labels that the gate set aside (policy rule L5, `readerCase()` in
`src/shared/policy.ts`), in the trained version that was tried, with these thresholds (`thresholds.json` beside the model):

- **band** (0.99): the gate scored the label between 0.5 and its cut of 0.98;
- **veto** (0.9): a veto that reads the words around the label dropped it, and the gate still
  scored it at least 0.2. Without that floor the reader would have hidden 19 units on the ad-free
  test hosts (dictionary entries, links to articles about advertising); with it, none.

The thresholds were chosen on tuning sites and on ad-free training hosts that the reader was
not trained on. Training rows, the split of those hosts and the results are in
`training/reader/prepare_rows.py` and `reviews/dev-round7.md`, section 12.

## Input format (`src/shared/readerInput.ts`, version `rd2`)

One short text per unit, built from the same descriptor the gate and the local-model prompt
use. Nothing in it comes from a filter list. Lines, in order:

| Line | Content |
|---|---|
| `<lang> · <title>` | page language and title (title cut to 80 characters) |
| `label:` | the disclosure label's text, its source (own text, aria, alt, pseudo-element…), strength and where it sits; or `none` |
| `text:` | the unit's own text, up to 300 characters, with host names replaced by `<host>` |
| `links:` | link count, how many go off-site, and "(all)" when every link does |
| `frame:` | for frames only: title, same site / other site / no address, and the words of the frame's self-report |
| `shape:` | kind, tag, size rounded to 50 px, position, fixed, image |
| `context:` | siblings and parent, up to 120 characters |

The tokenizer cuts at 128 tokens (`READER_MAX_TOKENS`), and the closing `</s>` is kept on cut text.

## Model

- **Base:** `intfloat/multilingual-e5-small`. Licence: MIT, which allows redistribution. It is a BERT model with 12 layers and hidden size 384, and an XLM-R Unigram vocabulary of 250k pieces. In fp32 it has 118M parameters (471 MB), of which 96M are the embedding table.
- **Vocabulary pruning:** the script keeps every piece that the training corpora use, plus every single-character piece, so text the corpora never contained still tokenises without `<unk>`. It writes a pruned `tokenizer.json` and embedding table. On the round-7 rows this kept 41,248 pieces and left 37.5M parameters. On 2,000 texts, the pruned tokenizer produced the same pieces as the full one every time.
- **Head:** mean pooling, then `Linear(384, 2)`.
- **Training** (`training/reader/train_reader.py train`):
  - class-weighted cross-entropy;
  - AdamW at learning rate 5e-5, with linear warm-up and decay;
  - at most 4 epochs, with early stopping on the tune split's log loss (patience 1);
  - seed 7 and deterministic algorithms.
- **Rows:**
  - `seen` sites train and `tune` sites decide when to stop;
  - val, untouched and fresh sites are never written by `make_rows.mjs`;
  - labels come from the cloud judges' agreement only (Grok and Luna, see `training/label/cloud_agree.mjs`), and disputed rows are left out;
  - every label unit on the ad-free corpora's train sites is a negative, minus the allow-list in `audit/adfree/allow.json`.
- **Export:** ONNX at opset 17 (inputs `input_ids` and `attention_mask`; output `logits [n, 2]`), then dynamic int8 quantisation of the MatMul and Gather weights. The result is `reader.onnx` at 37.8 MB, plus `tokenizer.json` at 1.65 MB.

## Runtime in the extension

- The service worker opens an offscreen document (`reader.html`, reason `WORKERS`) the first time it needs the reader, and sends it batches of texts.
- `reader.js` uses `onnxruntime-web` 1.30.0 (MIT) with the WASM backend. The `.wasm` and `.mjs` files ship in `ort/`, and `wasmPaths` points at the extension's own URL, so nothing is fetched from the network.
- The tokenizer is `@huggingface/tokenizers` 0.2.0 (Apache-2.0, pure JS) reading the shipped `tokenizer.json`.
- A reader build adds:
  - the `offscreen` permission;
  - `cross_origin_embedder_policy: require-corp` and `cross_origin_opener_policy: same-origin`, so the offscreen document is cross-origin isolated and WASM can use threads (up to 4);
  - `content_security_policy.extension_pages` = `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'`. MV3 will not compile WASM without `'wasm-unsafe-eval'`. Scripts still load only from the package.
- **Fallback:** a call that fails or takes longer than 4 s returns nothing. The verdict then stands on the gate alone, and the reader is not tried again for a minute.
- The offscreen document answers only messages from its own extension, never from a tab.

## Build

```sh
WINNOW_READER=<dir with reader.onnx, tokenizer.json, tokenizer_config.json> WINNOW_DIST=.build-x node scripts/build.mjs
```

Without `WINNOW_READER`, the build has no offscreen permission, isolation headers or CSP change.

## Training run: one command

```sh
scripts/reader-run.sh [run-name]
```

The script runs these steps in order:

1. Agreement labels: `training/label/cloud_agree.mjs`. Disputed units go to `corpus-results/cloud/disputed.jsonl` for the local models.
2. Rows: `corpus-results/reader/rows.jsonl`.
3. Prune: `.cache/reader/<run>-pruned`.
4. Train: `.cache/reader/<run>`, with the log in `logs/<run>.log`.
5. Export: `.cache/reader/<run>-onnx`.
6. Build: `.build-<run>`, never `dist/`.

Every heavy step runs under `taskpolicy -b`.

## Checks

- `tests/unit/reader.test.ts`:
  - the input format;
  - JS and Python tokenizers give the same ids on 28 texts, covering several languages, emoji and a 2,000-character text.
- `scripts/reader-measure.mjs` (headless): on a reader build, reports
  - the zip size added;
  - the cold start;
  - the time per call for 1, 10 and 40 units;
  - the largest difference between the extension's probabilities and Python's (`train_reader.py parity`) on the same ONNX file.

### Early measurements on a dummy model (random weights, same architecture)

These were taken on 2026-12-10 at about 19:00 with one headless Chromium, and the whole browser ran under `taskpolicy -b`. That is the daytime rule, and on Apple silicon it confines the process to the efficiency cores at background priority. So the times are a worst case; they were not repeated, because no reader ships.

| | Dummy, 12 layers |
|---|---|
| Zip size added (deflate, level 9) | 36.0 MB (53.8 MB unpacked: model 37.8, `ort-wasm-simd-threaded.wasm` 14, tokenizer 1.7, JS) |
| Cold start (offscreen document created → model loaded and first answer) | 3.2 s |
| Cross-origin isolated / threads | yes / 4 |
| One call of 1 unit | 416 ms |
| One call of 10 units | 6.6 s (664 ms per unit) |
| One call of 40 units | 36.2 s (906 ms per unit) |
| Parity with Python (largest difference in p over 28 texts) | 0.0018 |

The batches in this measurement repeat the 28 parity texts, and one of those is 2,000 characters long, so every batch is padded to the full 128 tokens.

**What this means for the design.**
- Twelve layers at 128 tokens is too slow for a page, even allowing for the efficiency cores: a batch of 40 units cannot finish inside the 4-second budget.
- The trained reader therefore has 4 layers. Keeping the first 4 layers was expected to cut the time per unit by about 3× (`LAYERS=4 scripts/reader-run.sh`, or `train_reader.py train --layers 4`).
- The reader should also be called only on the units the gate leaves unsure, not on every candidate.
- The 36 MB of zip size is within the 80 MB allowed. Keeping 4 layers would remove about 8 MB more from the model.
