#!/bin/sh
# Round 7, after the three-class definition: re-ask one judge on the disputed banner rows
# (banner2), then finish the frame set, both with the current prompt.
#   scripts/cloud-judge2.sh <codex|grok> <batch size>
J=$1; B=$2
for pair in "banner2:banner2" "frame:frame"; do
  set=${pair%%:*}
  node --experimental-strip-types training/calib/batch.mjs "$J" "corpus-results/cloud/$set-items.jsonl" "corpus-results/cloud/$set-$J.jsonl" --batch "$B"
  code=$?
  if [ $code -eq 3 ]; then echo "$J stopped on $set"; exit 3; fi
done
echo "$J finished"
