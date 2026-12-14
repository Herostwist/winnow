#!/bin/sh
# Round 7: the reader experiment in one command (after 23:00; heavy).
#   [LAYERS=N] scripts/reader-run.sh [run-name]     (LAYERS: keep the first N encoder layers; default all 12)
# 1. labels from the cloud judges' agreement   → corpus-results/<corpus>/judge-cloud.jsonl
# 2. rows (train = seen sites + ad-free train negatives, stop = tune) → corpus-results/reader/rows.jsonl
# 3. prune the vocabulary to the rows' pieces  → .cache/reader/<run>-pruned
# 4. fine-tune (class weights, early stop on tune, seed 7) → .cache/reader/<run>
# 5. export to ONNX + int8                     → .cache/reader/<run>-onnx
# 6. build an extension with it                → .build-<run> (never dist/)
# Val, untouched and fresh splits are not touched here.
set -e
RUN=${1:-reader-$(date +%Y%m%d-%H%M)}
R=$(cd "$(dirname "$0")/.." && pwd)
CORPORA="r6-adsites-train r6-checker5-dev r6-pooltune r7-shops-train r7-frames-train r7-frames-tune"
cd "$R"
node training/label/cloud_agree.mjs
mkdir -p corpus-results/reader logs
taskpolicy -b node --experimental-strip-types training/reader/make_rows.mjs --judge judge-cloud.jsonl --split seen,tune --adfree r6-adfree-base,r6-adfree-extra $CORPORA > corpus-results/reader/rows.jsonl
python3 -c "
import json,collections
c=collections.Counter((r['split'],r.get('y')) for r in map(json.loads,open('corpus-results/reader/rows.jsonl')))
print('rows by (split, y):',dict(c))"
cd training/reader/env
taskpolicy -b uv run python ../train_reader.py prune --base "$R/.cache/hf/multilingual-e5-small" --rows "$R/corpus-results/reader/rows.jsonl" --out "$R/.cache/reader/$RUN-pruned"
taskpolicy -b uv run python ../train_reader.py train --base "$R/.cache/reader/$RUN-pruned" --rows "$R/corpus-results/reader/rows.jsonl" --layers "${LAYERS:-0}" --out "$R/.cache/reader/$RUN" 2>&1 | tee "$R/logs/$RUN.log"
taskpolicy -b uv run python ../train_reader.py export --model "$R/.cache/reader/$RUN" --out "$R/.cache/reader/$RUN-onnx"
cd "$R"
WINNOW_READER=".cache/reader/$RUN-onnx" WINNOW_DIST=".build-$RUN" node scripts/build.mjs
echo "reader run $RUN done: model .cache/reader/$RUN-onnx, build .build-$RUN, log logs/$RUN.log"
