#!/bin/sh
# Round 7: run one cloud judge over the item sets in order (gate, banners, frames).
#   scripts/cloud-judge.sh <codex|grok> <batch size>
# Items and answers live in corpus-results/cloud/ (gitignored); answers are cached in .cache/.
J=$1; B=$2
for set in gate banner frame; do
  node --experimental-strip-types training/calib/batch.mjs "$J" "corpus-results/cloud/$set-items.jsonl" "corpus-results/cloud/$set-$J.jsonl" --batch "$B"
  code=$?
  if [ $code -eq 3 ]; then echo "$J stopped on $set"; exit 3; fi
done
echo "$J finished"
