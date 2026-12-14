#!/bin/sh
# Round 7, three-class prompt: one judge re-asks, in order, then finishes the frame set.
#   scripts/cloud-judge3.sh <codex|grok> <batch size>
#   1. calibration units (audit/calib/items.jsonl → audit/calib/judge-<name>3.jsonl)
#   2. gate rows still disputed after the training merge (gate2)
#   3. frame rows this judge answered "unsure" under the old prompt (frame2-<judge>)
#   4. the rest of the frame set
J=$1; B=$2
NAME=$J; [ "$J" = codex ] && NAME=luna
run() { node --experimental-strip-types training/calib/batch.mjs "$J" "$1" "$2" --batch "$B"; c=$?; [ $c -eq 3 ] && { echo "$J stopped on $1"; exit 3; }; }
run audit/calib/items.jsonl "audit/calib/judge-${NAME}3.jsonl"
run corpus-results/cloud/gate2-items.jsonl "corpus-results/cloud/gate2-$J.jsonl"
run "corpus-results/cloud/frame2-$J-items.jsonl" "corpus-results/cloud/frame2-$J.jsonl"
run corpus-results/cloud/frame-items.jsonl "corpus-results/cloud/frame-$J.jsonl"
echo "$J finished"
